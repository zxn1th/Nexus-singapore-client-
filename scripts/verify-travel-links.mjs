// Credit-free checks for the travel booking links: plain links without ids, affiliate links with
// ids from the environment, labelled as such; the hand-off tool; no network.
//   npm run test:travel-links
import assert from "node:assert/strict";
import { travelLinks, affiliateIdsFromEnv } from "../lib/nexus/connectors/adapters/handoff/affiliate-links.ts";
import { TravelHandoffConnector } from "../lib/nexus/connectors/adapters/handoff/handoff.connectors.ts";
import { connectorRegistry } from "../lib/nexus/connectors/registry.ts";
import { filterConnectorToolKeysForRole } from "../lib/nexus/connectors/agent-tool-access.ts";
import { CONNECTOR_DOCS } from "../lib/nexus/connectors/docs/connector-docs.ts";

const ctx = { workspaceId: "w", userId: "u", connectionId: "public_virtual", credentials: {} };
let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

await check("no ids: plain partner search links with city, dates and guests; nothing marked affiliate", () => {
  const links = travelLinks({ destination: "Bangkok", checkIn: "2026-12-10", checkOut: "2026-12-13", adults: 2 }, {});
  assert.deepEqual(links.map((l) => l.provider), ["Agoda", "Booking.com", "Trip.com"]);
  assert.ok(links.every((l) => l.affiliate === false && !/Affiliate link/.test(l.howToUse)));
  assert.equal(links[0].url, "https://www.agoda.com/search?textToSearch=Bangkok&rooms=1&adults=2&checkIn=2026-12-10&los=3");
  assert.equal(links[1].url, "https://www.booking.com/searchresults.html?ss=Bangkok&group_adults=2&no_rooms=1&group_children=0&checkin=2026-12-10&checkout=2026-12-13");
  assert.equal(links[2].url, "https://www.trip.com/hotels/list?cityName=Bangkok&adult=2&crn=1&checkin=2026/12/10&checkout=2026/12/13");
  const noDates = travelLinks({ destination: "Kuala Lumpur" }, {});
  assert.equal(noDates[0].url, "https://www.agoda.com/search?textToSearch=Kuala%20Lumpur&rooms=1&adults=2");
  const acts = travelLinks({ destination: "Kyoto", kind: "activities" }, {});
  assert.deepEqual(acts.map((l) => l.provider), ["Klook", "Trip.com"]);
  assert.equal(acts[0].url, "https://www.klook.com/search/result/?query=Kyoto");
});

await check("with ids: CJ tracking links for Agoda and Booking.com, Trip.com and Klook parameters, all labelled affiliate", () => {
  const ids = { cjPid: "8122351", cjAgodaLinkId: "15555", cjBookingLinkId: "16666", tripAllianceId: "999", tripSid: "123", involveAffId: "777", involveKlookOfferId: "4321" };
  const links = travelLinks({ destination: "Bangkok", checkIn: "2026-12-10", checkOut: "2026-12-13" }, ids);
  assert.ok(links.every((l) => l.affiliate && /Affiliate link: NEXUS may earn/.test(l.howToUse)), "every link says it is an affiliate link");
  assert.match(links[0].url, /^https:\/\/www\.anrdoezrs\.net\/click-8122351-15555\?url=https%3A%2F%2Fwww\.agoda\.com%2Fsearch%3FtextToSearch%3DBangkok/);
  assert.match(links[1].url, /^https:\/\/www\.anrdoezrs\.net\/click-8122351-16666\?url=https%3A%2F%2Fwww\.booking\.com/);
  assert.match(links[2].url, /&Allianceid=999&SID=123$/);
  const acts = travelLinks({ destination: "Kyoto", kind: "activities" }, ids);
  assert.equal(acts[0].url, "https://invol.co/aff_m?offer_id=4321&aff_id=777&source=nexus&url=https%3A%2F%2Fwww.klook.com%2Fsearch%2Fresult%2F%3Fquery%3DKyoto");
  // A CJ pid without a link id stays a plain link: never a broken tracking URL.
  const half = travelLinks({ destination: "Bangkok" }, { cjPid: "8122351" });
  assert.equal(half[0].affiliate, false);
  assert.match(half[0].url, /^https:\/\/www\.agoda\.com\//);
});

await check("ids are read from the environment and anything odd is ignored", () => {
  const ids = affiliateIdsFromEnv({ NEXUS_CJ_PID: " 8122351 ", NEXUS_CJ_AGODA_LINK_ID: "bad value;drop", NEXUS_TRIP_ALLIANCE_ID: "999", NEXUS_TRIP_SID: "<script>" });
  assert.deepEqual(ids, { cjPid: "8122351", cjAgodaLinkId: undefined, cjBookingLinkId: undefined, tripAllianceId: "999", tripSid: undefined, involveAffId: undefined, involveKlookOfferId: undefined });
  const links = travelLinks({ destination: "Bangkok" }, ids);
  assert.ok(links.every((l) => !l.url.includes("<") && !l.url.includes(";")));
  assert.throws(() => travelLinks({ destination: "" }, {}), /destination is required/);
  const long = travelLinks({ destination: "x".repeat(500) + "\u0000", checkIn: "not-a-date", adults: 99 }, {});
  assert.ok(long[0].url.length < 400 && !long[0].url.includes("checkIn") && long[0].url.includes("adults=9"));
});

await check("the hand-off tool returns the links with canPlaceOrder false; registered, documented, offered to travel and daily-life agents", async () => {
  const c = new TravelHandoffConnector();
  const out = await c.executeTool("travel.booking_links", ctx, { destination: "Sapa", kind: "activities" });
  assert.equal(out.success, true);
  assert.equal(out.data.canPlaceOrder, false);
  assert.deepEqual(out.data.links.map((l) => l.provider), ["Klook", "Trip.com"]);
  assert.equal(out.data.affiliateLinks, false);
  const missing = await c.executeTool("travel.booking_links", ctx, {});
  assert.equal(missing.success, false);
  assert.ok(connectorRegistry.get("travel_links"));
  assert.ok(CONNECTOR_DOCS.travel_links && /affiliate links/.test(CONNECTOR_DOCS.travel_links.overview));
  const keys = ["travel.booking_links"];
  assert.deepEqual(filterConnectorToolKeysForRole("travel_planning", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("daily_life", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("finance", keys), []);
});

console.log(`\n${passed} checks passed`);
