// Credit-free checks for the everyday connectors: food delivery, rides and
// grocery handoffs, and transit directions. fetch is mocked; no network calls.
import assert from "node:assert/strict";
import {
  FoodDeliveryHandoffConnector,
  RideHandoffConnector,
  GroceryHandoffConnector,
} from "../lib/nexus/connectors/adapters/handoff/handoff.connectors.ts";
import { TransitConnector } from "../lib/nexus/connectors/adapters/transit/transit.connector.ts";
import { connectorRegistry } from "../lib/nexus/connectors/registry.ts";
import { filterConnectorToolKeysForRole } from "../lib/nexus/connectors/agent-tool-access.ts";

const ctx = { workspaceId: "w", userId: "u", connectionId: "public_virtual", credentials: {} };
const realFetch = globalThis.fetch;

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    const { status = 200, body = {} } = handler(String(url), init) || {};
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return calls;
}

const TFL_BODY = {
  journeys: [
    {
      startDateTime: "2026-12-10T15:01:00",
      arrivalDateTime: "2026-12-10T16:06:00",
      duration: 65,
      fare: { totalCost: 2900 },
      legs: [{ mode: { name: "national-rail" }, instruction: { summary: "Heathrow Express to London Paddington" }, duration: 15, departureTime: "2026-12-10T15:17:00" }],
    },
  ],
};

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
  passed += 1;
  console.log(`ok - ${name}`);
}

const providers = (out) => out.data.links.map((l) => l.provider);

await check("food: McSpicy gets McDelivery first, GrabFood search and nearby outlets, no network", async () => {
  const calls = mockFetch(() => ({}));
  const out = await new FoodDeliveryHandoffConnector().executeTool("food.find_delivery", ctx, { query: "McSpicy meal", area: "Tampines" });
  assert.equal(out.success, true);
  assert.deepEqual(providers(out), ["McDelivery", "GrabFood", "foodpanda", "Deliveroo", "Google Maps"]);
  assert.match(out.data.links[1].url, /^https:\/\/food\.grab\.com\/sg\/en\/restaurants\?search=McSpicy%20meal$/);
  assert.match(out.data.links[4].url, /query=McSpicy%20meal%20near%20Tampines/);
  assert.equal(out.data.canPlaceOrder, false);
  assert.match(out.data.note, /cannot place orders/);
  assert.equal(calls.length, 0);
});

await check("food: 'mac and cheese' is not treated as McDonald's", async () => {
  const out = await new FoodDeliveryHandoffConnector().executeTool("food.find_delivery", ctx, { query: "mac and cheese" });
  assert.ok(!providers(out).includes("McDelivery"));
  const mac = await new FoodDeliveryHandoffConnector().executeTool("food.find_delivery", ctx, { query: "i want mac for lunch" });
  assert.equal(providers(mac)[0], "McDelivery");
});

await check("food: outside Singapore only the maps link is offered", async () => {
  const out = await new FoodDeliveryHandoffConnector().executeTool("food.find_delivery", ctx, { query: "pizza", country: "gb" });
  assert.deepEqual(providers(out), ["Google Maps"]);
});

await check("food: missing query fails clearly; control characters are stripped and long text capped", async () => {
  const bad = await new FoodDeliveryHandoffConnector().executeTool("food.find_delivery", ctx, { query: "   " });
  assert.equal(bad.success, false);
  assert.equal(bad.error.code, "INVALID_INPUT");
  const out = await new FoodDeliveryHandoffConnector().executeTool("food.find_delivery", ctx, { query: `laksa\u0000\n${"x".repeat(500)}` });
  assert.equal(out.data.query.length, 200);
  assert.ok(!/[\u0000-\u001f]/.test(out.data.query));
});

await check("rides: Singapore gets Grab and Gojek, London gets Uber, Malaysia gets Grab only", async () => {
  const rides = new RideHandoffConnector();
  const sg = await rides.executeTool("rides.get_ride_links", ctx, { destination: "Changi Airport T3" });
  assert.deepEqual(providers(sg), ["Grab", "Gojek", "Google Maps"]);
  const gb = await rides.executeTool("rides.get_ride_links", ctx, { destination: "Big Ben", country: "GB" });
  assert.deepEqual(providers(gb), ["Uber", "Google Maps"]);
  assert.match(gb.data.links[0].url, /dropoff\[formatted_address\]=Big%20Ben/);
  const my = await rides.executeTool("rides.get_ride_links", ctx, { destination: "KLCC", country: "MY" });
  assert.deepEqual(providers(my), ["Grab", "Google Maps"]);
  assert.match(my.data.links[0].url, /grab\.com\/my\//);
});

await check("groceries: two search links per item, capped at 10 items, empty list rejected", async () => {
  const groceries = new GroceryHandoffConnector();
  const out = await groceries.executeTool("groceries.search_links", ctx, { items: ["eggs", "milk"] });
  assert.equal(out.data.links.length, 4);
  assert.match(out.data.links[0].url, /fairprice\.com\.sg\/search\?query=eggs/);
  const many = await groceries.executeTool("groceries.search_links", ctx, { items: Array.from({ length: 12 }, (_, i) => `item ${i}`) });
  assert.equal(many.data.items.length, 10);
  assert.equal(many.data.droppedItems, 2);
  const empty = await groceries.executeTool("groceries.search_links", ctx, { items: ["", "  "] });
  assert.equal(empty.success, false);
});

await check("transit: outside Great Britain returns links only, without network calls", async () => {
  const calls = mockFetch(() => ({}));
  const out = await new TransitConnector().executeTool("transit.directions", ctx, { from: "Changi Airport", to: "Marina Bay Sands", city: "Singapore" });
  assert.equal(out.success, true);
  assert.equal(out.data.liveRoutes, null);
  assert.equal(out.isLive, false);
  assert.match(out.data.links[0].url, /google\.com\/maps\/dir\/\?api=1&origin=Changi%20Airport&destination=Marina%20Bay%20Sands&travelmode=transit/);
  assert.equal(calls.length, 0);
});

await check("transit: London uses the Heathrow pin, a map lookup for the hotel and TfL with the date", async () => {
  const calls = mockFetch((url) => {
    if (url.startsWith("https://photon.komoot.io/")) {
      return { body: { features: [{ geometry: { coordinates: [-0.09064, 51.49385] }, properties: { name: "Rest Up London", city: "London" } }] } };
    }
    return { body: TFL_BODY };
  });
  const out = await new TransitConnector().executeTool("transit.directions", ctx, {
    from: "Heathrow Airport",
    to: "Rest Up London",
    city: "London",
    departAt: "2026-12-10T15:00",
  });
  const tflCall = calls.find((u) => u.startsWith("https://api.tfl.gov.uk/"));
  assert.ok(tflCall.includes(encodeURIComponent("51.4713,-0.4525")), "Heathrow pinned to the station");
  assert.ok(tflCall.includes(encodeURIComponent("51.49385,-0.09064")), "hotel from the map lookup");
  assert.match(tflCall, /date=20261210&time=1500&timeIs=Departing/);
  assert.equal(out.isLive, true);
  assert.equal(out.data.liveRoutes.from, "Heathrow Terminals 2 & 3");
  assert.equal(out.data.liveRoutes.journeys[0].fareGBP, 29);
  assert.equal(out.data.liveRoutes.journeys[0].legs[0].summary, "Heathrow Express to London Paddington");
});

await check("transit: TfL place lists are resolved with the best match and retried once", async () => {
  let tflHits = 0;
  const calls = mockFetch((url) => {
    if (url.startsWith("https://photon.komoot.io/")) return { body: { features: [] } };
    tflHits += 1;
    if (tflHits === 1) {
      return {
        status: 300,
        body: {
          fromLocationDisambiguation: { matchStatus: "list", disambiguationOptions: [{ parameterValue: "low", matchQuality: 500 }, { parameterValue: "1000001", matchQuality: 990 }] },
          toLocationDisambiguation: { matchStatus: "identified" },
        },
      };
    }
    return { body: TFL_BODY };
  });
  const out = await new TransitConnector().executeTool("transit.directions", ctx, { from: "Somewhere vague", to: "51.5007,-0.1246", city: "London" });
  const tflCalls = calls.filter((u) => u.startsWith("https://api.tfl.gov.uk/"));
  assert.equal(tflCalls.length, 2);
  assert.match(tflCalls[1], /JourneyResults\/1000001\/to\//);
  assert.equal(out.data.liveRoutes.journeys.length, 1);
});

await check("transit: a TfL failure still returns the map links with a clear note", async () => {
  mockFetch((url) => (url.startsWith("https://api.tfl.gov.uk/") ? { status: 404, body: {} } : { body: { features: [] } }));
  const out = await new TransitConnector().executeTool("transit.directions", ctx, { from: "Gatwick", to: "Big Ben", city: "London" });
  assert.equal(out.success, true);
  assert.equal(out.data.liveRoutes, null);
  assert.match(out.data.liveRoutesNote, /HTTP 404.*Google Maps/);
  assert.equal(out.data.links.length, 2);
});

await check("transit: a map match outside Great Britain is ignored", async () => {
  const calls = mockFetch((url) =>
    url.startsWith("https://photon.komoot.io/")
      ? { body: { features: [{ geometry: { coordinates: [103.86, 1.28] }, properties: { name: "Big Ben Cafe" } }] } }
      : { body: TFL_BODY }
  );
  await new TransitConnector().executeTool("transit.directions", ctx, { from: "Big Ben", to: "Gatwick", city: "London" });
  const tflCall = calls.find((u) => u.startsWith("https://api.tfl.gov.uk/"));
  assert.match(tflCall, /JourneyResults\/Big%20Ben\/to\//);
});

await check("transit: bad departAt and driving mode", async () => {
  const calls = mockFetch(() => ({ body: TFL_BODY }));
  const bad = await new TransitConnector().executeTool("transit.directions", ctx, { from: "A", to: "B", city: "London", departAt: "10/12/2026 3pm" });
  assert.equal(bad.success, false);
  assert.match(bad.error.message, /YYYY-MM-DDTHH:mm/);
  const drive = await new TransitConnector().executeTool("transit.directions", ctx, { from: "Heathrow", to: "Big Ben", city: "London", mode: "driving" });
  assert.equal(drive.data.liveRoutes, null);
  assert.match(drive.data.links[0].url, /travelmode=driving/);
  assert.equal(calls.length, 0);
});

await check("transit: towns named like airports are not pinned to the airport", async () => {
  const calls = mockFetch((url) =>
    url.startsWith("https://photon.komoot.io/")
      ? { body: { features: [{ geometry: { coordinates: [-0.4185, 51.8787] }, properties: { name: "Luton‮ station", city: "Luton" } }] } }
      : { body: TFL_BODY }
  );
  const out = await new TransitConnector().executeTool("transit.directions", ctx, { from: "Luton railway station", to: "Gatwick", city: "UK" });
  const tflCall = calls.find((u) => u.startsWith("https://api.tfl.gov.uk/"));
  assert.ok(tflCall.includes(encodeURIComponent("51.87870,-0.41850")), "Luton town uses the map lookup");
  assert.ok(tflCall.includes(encodeURIComponent("51.1564,-0.1611")), "bare 'Gatwick' still means the airport");
  assert.equal(out.data.liveRoutes.from, "Luton station, Luton", "map label cleaned of bidi characters");
  const t5 = await new TransitConnector().executeTool("transit.directions", ctx, { from: "Heathrow Airport at 5pm", to: "Big Ben", city: "London" });
  assert.equal(t5.data.liveRoutes.from, "Heathrow Terminals 2 & 3", "'at 5pm' is not Terminal 5");
});

await check("country names map to codes; unknown countries fail instead of defaulting to Singapore", async () => {
  const food = new FoodDeliveryHandoffConnector();
  const my = await new RideHandoffConnector().executeTool("rides.get_ride_links", ctx, { destination: "KLCC", country: "Malaysia" });
  assert.equal(my.data.country, "MY");
  const uk = await food.executeTool("food.find_delivery", ctx, { query: "pizza", country: "United Kingdom" });
  assert.deepEqual(providers(uk), ["Google Maps"]);
  const bad = await food.executeTool("food.find_delivery", ctx, { query: "pizza", country: "Narnia" });
  assert.equal(bad.success, false);
  assert.match(bad.error.message, /two-letter code/);
  const zw = await food.executeTool("food.find_delivery", ctx, { query: "la​ksa" });
  assert.equal(zw.data.query, "la ksa", "zero-width character removed");
});

await check("registry: new connectors are registered; catalogue-only cards have no adapter", async () => {
  for (const key of ["grab_food", "grab_ride", "lifestyle_shopping", "transit_rail_maps"]) {
    const adapter = connectorRegistry.get(key);
    assert.ok(adapter, `${key} registered`);
    assert.equal(adapter.authType, "NO_AUTH");
    assert.ok(adapter.listTools().length > 0);
  }
  for (const key of ["autodesk", "procore", "sharepoint_project", "custom_rest_api", "mcp_server"]) {
    assert.equal(connectorRegistry.get(key), undefined, `${key} stays Coming Soon`);
  }
});

await check("role filter: errands go to daily life, not to code or finance", async () => {
  const keys = ["food.find_delivery", "groceries.search_links", "rides.get_ride_links", "transit.directions"];
  assert.deepEqual(filterConnectorToolKeysForRole("daily_life", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("travel_planning", keys), ["rides.get_ride_links", "transit.directions"]);
  assert.deepEqual(filterConnectorToolKeysForRole("nb-recipe-meal-planning", keys), ["food.find_delivery", "groceries.search_links"]);
  assert.deepEqual(filterConnectorToolKeysForRole("code", keys), []);
  assert.deepEqual(filterConnectorToolKeysForRole("finance", keys), []);
});

console.log(`\n${passed} checks passed`);
