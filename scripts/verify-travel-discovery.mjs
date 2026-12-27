// Credit-free checks for the travel discovery tools (cheapest dates, activities).
// Uses a mocked Firecrawl transport; no network calls, no Firecrawl credits.
import assert from "node:assert/strict";
import {
  executeTravelDiscoveryTool,
  isTravelDiscoveryTool,
  travelDiscoveryTools,
} from "../lib/nexus/connectors/adapters/flights/travel-discovery.ts";

const iso = (offsetDays) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

function mockTransport({ places = {}, calendar = [], months = [], web = [], extractJson = {} } = {}) {
  const calls = { capabilities: [], search: [], extract: [] };
  return {
    calls,
    async runCapabilities(batch) {
      calls.capabilities.push(batch);
      return batch.map((c) => {
        if (c.capability === "flights/suggest_places") return { places: places[c.options.query] || [] };
        if (c.capability === "flights/price_calendar") return { currency: c.options.currency, days: calendar, source_url: "https://example/cal" };
        if (c.capability === "flights/monthly_prices") return { currency: c.options.currency, months, cheapest: months[0] || null };
        throw new Error(`unexpected capability ${c.capability}`);
      });
    },
    async search(body) {
      calls.search.push(body);
      return { success: true, data: { web }, creditsUsed: 2 };
    },
    async extract(url, prompt, schema, extra) {
      calls.extract.push({ url, extra });
      return { json: extractJson, sourceUrl: url };
    },
  };
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

await check("tool definitions are registered", async () => {
  const keys = travelDiscoveryTools().map((t) => t.key);
  assert.deepEqual(keys, ["flights.cheapest_dates", "activities.search", "activities.get_details"]);
  assert.ok(keys.every(isTravelDiscoveryTool));
  assert.equal(isTravelDiscoveryTool("flights.search_prices"), false);
});

await check("days mode with IATA codes skips place lookup and sorts cheapest days in window", async () => {
  const t = mockTransport({
    calendar: [
      { date: iso(1), amount: 300, group: "medium" },
      { date: iso(5), amount: 180, group: "low" },
      { date: iso(10), amount: 220, group: "low" },
      { date: iso(200), amount: 90, group: "low" },
      { date: iso(3), amount: null, group: null },
    ],
  });
  const out = await executeTravelDiscoveryTool("flights.cheapest_dates", t, { origin: "SIN", destination: "LHR", toDate: iso(30), currency: "sgd" });
  assert.equal(t.calls.capabilities.length, 1, "only the calendar call");
  const opts = t.calls.capabilities[0][0].options;
  assert.equal(opts.origin, "SIN");
  assert.equal(opts.destination, "LHR");
  assert.equal(opts.currency, "SGD");
  assert.deepEqual(out.cheapestDays.map((d) => d.fromPrice), [180, 220, 300], "out-of-window and unpriced days dropped");
  assert.equal(out.daysWithPrices, 3);
});

await check("city names are resolved in one batched suggest call", async () => {
  const t = mockTransport({
    places: {
      Singapore: [{ place_id: "SINS", city_id: "SINS", entity_id: "27546111", name: "Singapore" }],
      London: [
        { place_id: "LHR", city_id: "LOND", entity_id: "95565050", name: "London Heathrow" },
        { place_id: "LOND", city_id: "LOND", entity_id: "27544008", name: "London" },
      ],
    },
    calendar: [{ date: iso(2), amount: 500, group: "low" }],
  });
  await executeTravelDiscoveryTool("flights.cheapest_dates", t, { origin: "Singapore", destination: "London" });
  assert.equal(t.calls.capabilities.length, 2, "suggest batch + calendar");
  assert.equal(t.calls.capabilities[0].length, 2, "both places in one request");
  const cal = t.calls.capabilities[1][0].options;
  assert.equal(cal.origin, "SINS");
  assert.equal(cal.destination, "LOND", "city entry preferred over first airport");
});

await check("short place names like Goa are looked up, not guessed as codes", async () => {
  const t = mockTransport({
    places: {
      Goa: [{ place_id: "GOI", city_id: "GOIA", entity_id: "128667000", name: "Goa" }],
      bali: [{ place_id: "DPS", city_id: "DPSA", entity_id: "95673300", name: "Denpasar" }],
    },
    calendar: [{ date: iso(2), amount: 150, group: "low" }],
  });
  await executeTravelDiscoveryTool("flights.cheapest_dates", t, { origin: "bali", destination: "Goa" });
  assert.equal(t.calls.capabilities[0].length, 2, "both names resolved");
  const cal = t.calls.capabilities[1][0].options;
  assert.equal(cal.origin, "DPS");
  assert.equal(cal.destination, "GOI");
});

await check("months mode resolves entity ids even for IATA codes", async () => {
  const t = mockTransport({
    places: {
      SIN: [{ place_id: "SIN", city_id: "SINS", entity_id: "95673375", name: "Singapore Changi" }],
      HAN: [{ place_id: "HAN", city_id: "HANA", entity_id: "95673519", name: "Hanoi" }],
    },
    months: [{ year: 2027, month: 2, amount: 210, price_category: "PRICE_CATEGORY_LOWEST" }],
  });
  const out = await executeTravelDiscoveryTool("flights.cheapest_dates", t, { origin: "SIN", destination: "HAN", mode: "months" });
  const opts = t.calls.capabilities[1][0].options;
  assert.equal(opts.origin_entity_id, "95673375");
  assert.equal(opts.destination_entity_id, "95673519");
  assert.equal(out.months[0].fromPrice, 210);
});

await check("bad dates are rejected before any request", async () => {
  const t = mockTransport();
  await assert.rejects(
    executeTravelDiscoveryTool("flights.cheapest_dates", t, { origin: "SIN", destination: "HAN", fromDate: "15/11/2026" }),
    /YYYY-MM-DD/
  );
  assert.equal(t.calls.capabilities.length, 0);
});

await check("activities.search keeps only marketplace links and extracts hints", async () => {
  const t = mockTransport({
    web: [
      { url: "https://www.getyourguide.com/sapa-l1234/trek-t1", title: "Sapa: 2-Day Trek with Homestay", description: "From S$ 58 per person. Rated 4.8 out of 5" },
      { url: "https://www.klook.com/activity/999-fansipan/", title: "Fansipan Cable Car Ticket", description: "US$ 32.50 instant confirmation" },
      { url: "https://random-blog.example/sapa", title: "My Sapa blog", description: "S$ 10" },
      { url: "https://www.viator.com/tours/Sapa/pickup", title: "Sapa day trip", description: "Free pickup from 5 star hotels and 25 stars reviews" },
    ],
  });
  const out = await executeTravelDiscoveryTool("activities.search", t, { destination: "Sapa", interests: "trekking" });
  assert.equal(out.resultsReturned, 3, "blog result filtered out");
  assert.equal(out.activities[2].ratingHint, null, "'5 star hotels' is not a rating");
  assert.equal(out.activities[0].provider, "GetYourGuide");
  assert.equal(out.activities[0].priceHint, "From S$ 58");
  assert.equal(out.activities[0].ratingHint, "4.8");
  assert.equal(out.activities[1].priceHint, "US$ 32.50");
  const body = t.calls.search[0];
  assert.ok(body.includeDomains.includes("klook.com") && body.includeDomains.includes("www.klook.com"));
  assert.equal(body.country, "SG");
  assert.match(body.query, /Sapa trekking/);
});

await check("activities.get_details refuses non-marketplace URLs", async () => {
  const t = mockTransport();
  await assert.rejects(executeTravelDiscoveryTool("activities.get_details", t, { url: "https://evil.example/x" }), /only reads/);
  await assert.rejects(executeTravelDiscoveryTool("activities.get_details", t, { url: "http://www.viator.com/x" }), /only reads/);
  assert.equal(t.calls.extract.length, 0);
});

await check("activities.get_details extracts with the auto proxy", async () => {
  const t = mockTransport({ extractJson: { name: "Fansipan Cable Car", priceFrom: "32.50", currency: "USD" } });
  const out = await executeTravelDiscoveryTool("activities.get_details", t, { url: "https://www.klook.com/activity/999-fansipan/" });
  assert.equal(t.calls.extract[0].extra.proxy, "auto");
  assert.equal(out.provider, "Klook");
  assert.equal(out.priceFrom, "32.50");
});

await check("activities.get_details fails clearly when the page cannot be read", async () => {
  const t = mockTransport({ extractJson: {} });
  await assert.rejects(
    executeTravelDiscoveryTool("activities.get_details", t, { url: "https://www.getyourguide.com/sapa-l1234/trek-t1" }),
    /could not be read/
  );
});

await check("extracted fields cannot overwrite provider", async () => {
  const t = mockTransport({ extractJson: { name: "X", priceFrom: "10", provider: "Spoofed" } });
  const out = await executeTravelDiscoveryTool("activities.get_details", t, { url: "https://www.viator.com/tours/x" });
  assert.equal(out.provider, "Viator");
});

console.log(`\n${passed} checks passed`);
