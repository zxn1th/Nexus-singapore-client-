// Checks the HDB flat value connector and flat watch with a fake valuation service (no network)
// and a throwaway database. Run: npm run test:flat-watch
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-flat-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const watch = await import("../lib/nexus/flats/watch.ts");
const { HdbFlatConnector } = await import("../lib/nexus/connectors/adapters/flats/hdb-flat.connector.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { filterConnectorToolKeysForRole } = await import("../lib/nexus/connectors/agent-tool-access.ts");
const { CONNECTOR_DOCS } = await import("../lib/nexus/connectors/docs/connector-docs.ts");
const rules = await import("../lib/nexus/brief/rules.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ---------------------------------------------------------------- fake valuation service

const calls = [];
let median = 690000;
let latestMonth = "2026-11";
let down = false;
const answer = (q) => {
  if (/^5 room$/i.test(q.trim())) return { ok: true, needs: "Which town or street is the flat on?" };
  const cck = /choa chu kang/i.test(q);
  const woodlands = /woodlands/i.test(q);
  return {
    ok: true,
    label: cck ? "5-Room at Choa Chu Kang Ave 5" : woodlands ? "4-Room at Woodlands Dr 14" : "4-Room at Northshore Dr",
    parsed: cck ? { town: "CHOA CHU KANG", flatType: "5 ROOM", street: "CHOA CHU KANG AVE 5", block: "487A" } : woodlands ? { town: "WOODLANDS", flatType: "4 ROOM", street: "WOODLANDS DR 14", block: "512" } : { town: "PUNGGOL", flatType: "4 ROOM", street: "NORTHSHORE DR", block: /420A/i.test(q) ? "420A" : "421B" },
    latestMonth,
    sale: { basis: "street", windowMonths: 12, range: { median, p25: median - 36250, p75: median + 22375, n: 44 }, comparables: [{ month: latestMonth, block: "487A", street: "CHOA CHU KANG AVE 5", storey: "01 TO 03", sqm: 113, remainingLease: "88 years", price: 630000 }] },
    trend: [{ month: "2023-12", median: 595000, n: 24 }, { month: latestMonth, median: 648000, n: 5 }],
    rent: { basis: "street", windowMonths: 12, range: { median: 3100, p25: 2775, p75: 3300, n: 19 } },
    asking: /\$?\d+k|\$\d/.test(q) ? { amount: 620000, kind: "sale", line: "Asking $620,000 is 10% below recent sales (median $690,000)." } : null,
    note: "Indicative only, based on HDB resale transactions.",
    source: "HDB resale and rental transactions via data.gov.sg",
  };
};
watch.setFlatFetchForTests(async (url) => {
  const u = new URL(url);
  calls.push(u.searchParams.get("q"));
  if (down) return new Response(JSON.stringify({ ok: false, error: "data_unavailable", message: "HDB data could not be read right now. Try again in a minute." }), { status: 503 });
  return new Response(JSON.stringify(answer(u.searchParams.get("q"))), { status: 200, headers: { "content-type": "application/json" } });
});

const ctx = { workspaceId: "ws_flat", userId: "u1", connectionId: "public_virtual", credentials: {} };
const flat = new HdbFlatConnector();

try {
  await check("flat.value: value line, comparables, rent, asking line and the web page link; a vague flat gets a question", async () => {
    const out = await flat.executeTool("flat.value", ctx, { flat: "is $620k fair for blk 487A choa chu kang ave 5 5 room" });
    assert.equal(out.success, true, JSON.stringify(out.error));
    assert.equal(out.data.answered, true);
    assert.equal(out.data.valueLine, "5-Room at Choa Chu Kang Ave 5: about $690,000 ($653,750 to $712,375, 44 sales in 12 months)");
    assert.equal(out.data.askingLine, "Asking $620,000 is 10% below recent sales (median $690,000).");
    assert.equal(out.data.rent.median, 3100);
    assert.match(out.data.webPage, /^https:\/\/nexusaios\.space\/flat-worth\?q=/);
    assert.match(calls[0], /choa chu kang/);
    const vague = await flat.executeTool("flat.value", ctx, { flat: "5 room" });
    assert.equal(vague.data.answered, false);
    assert.match(vague.data.needs, /Which town/);
  });

  await check("flat.watch saves once per flat (10 max), flat.list refreshes, the brief line reports the move, flat.unwatch by words", async () => {
    const w1 = await flat.executeTool("flat.watch", ctx, { flat: "blk 487A choa chu kang ave 5 5 room" });
    assert.equal(w1.success, true, JSON.stringify(w1.error));
    assert.equal(w1.data.alreadyWatched, false);
    const again = await flat.executeTool("flat.watch", ctx, { flat: "5 room blk 487A choa chu kang ave 5" });
    assert.equal(again.data.alreadyWatched, true, "same flat, same watch");
    await flat.executeTool("flat.watch", ctx, { flat: "blk 421b northshore drive 4 room" });
    await flat.executeTool("flat.watch", ctx, { flat: "420A northshore drive 4 room" });
    assert.equal(await prisma.flatWatch.count({ where: { workspaceId: "ws_flat" } }), 3, "different blocks are different watches");

    // The market moves: the next refresh reports it and a new sale month.
    median = 702000;
    latestMonth = "2026-12";
    const lines = await watch.refreshWatches("ws_flat");
    assert.equal(lines.length, 3);
    assert.equal(lines[0].change, 12000);
    assert.match(lines[0].line, /^5-Room at Choa Chu Kang Ave 5: \$702,000 \(middle of 44 sales on the street\); up \$12,000 since \d{4}-\d{2}-\d{2}; new sale: Blk 487A 01 TO 03 at \$630,000; rent about \$3,100\/month\.$/);
    const second = await watch.refreshWatches("ws_flat");
    assert.match(second[0].line, /unchanged since the last check/);
    assert.ok(!/new sale/.test(second[0].line), "the same latest month is not reported twice");

    const list = await flat.executeTool("flat.list", ctx, {});
    assert.equal(list.data.count, 3);

    const gone = await flat.executeTool("flat.unwatch", ctx, { flat: "northshore 420A" });
    assert.equal(gone.data.removed, 1);
    assert.equal(gone.data.remaining.length, 2);
    const none = await flat.executeTool("flat.unwatch", ctx, { flat: "bishan" });
    assert.equal(none.data.removed, 0);

    for (let i = 0; i < 8; i += 1) await prisma.flatWatch.create({ data: { workspaceId: "ws_flat", userId: "u1", query: `q${i}`, label: `L${i}`, town: "T", flatType: "3 ROOM", street: `S${i}`, block: null } });
    const full = await flat.executeTool("flat.watch", ctx, { flat: "4 room woodlands dr 14 blk 512" });
    assert.equal(full.success, false);
    assert.match(full.error.message, /already watch 10 flats/);
  });

  await check("the brief's 'Your flats' section: empty note without watches, lines with them, a down service becomes a note not a crash", async () => {
    const { flatsSection } = await import("../lib/nexus/brief/sections.ts");
    const empty = await flatsSection({ workspaceId: "ws_none", userId: "u", date: "2026-11-10", since: new Date(), now: new Date(), deps: {} });
    assert.equal(empty.state, "empty");
    assert.match(empty.note, /watch my flat/);
    assert.equal(rules.BRIEF_SECTION_TITLES.flats, "Your flats");
    assert.ok(rules.BRIEF_SECTION_ORDER.includes("flats"));
    const withFlats = await flatsSection({ workspaceId: "ws_flat", userId: "u1", date: "2026-11-10", since: new Date(), now: new Date(), deps: {} });
    assert.equal(withFlats.state, "ok");
    assert.ok(withFlats.items.some((i) => /Choa Chu Kang/.test(i)));
    down = true;
    const broken = await flatsSection({ workspaceId: "ws_flat", userId: "u1", date: "2026-11-10", since: new Date(), now: new Date(), deps: {} });
    assert.ok(broken.items.every((i) => /couldn't check this morning/.test(i)));
    down = false;
  });

  await check("registered as a public connector with docs; daily-life, general and finance agents get the tools", () => {
    const def = connectorRegistry.get("hdb_flat");
    assert.ok(def && def.authType === "NO_AUTH");
    assert.deepEqual(def.listTools().map((t) => t.key), ["flat.value", "flat.watch", "flat.list", "flat.unwatch", "flat.sell_start", "flat.sale_status", "flat.sale_update", "flat.check_agent"]);
    assert.ok(CONNECTOR_DOCS.hdb_flat && /not a property agent/.test(CONNECTOR_DOCS.hdb_flat.overview));
    const keys = ["flat.value", "flat.watch"];
    assert.deepEqual(filterConnectorToolKeysForRole("daily_life", keys), keys);
    assert.deepEqual(filterConnectorToolKeysForRole("finance", keys), keys);
    assert.deepEqual(filterConnectorToolKeysForRole("code_engineer", keys), []);
  });
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
