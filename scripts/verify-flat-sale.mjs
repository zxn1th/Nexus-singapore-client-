// Checks the "sell my flat" journey and the CEA agent check with fakes (no network) and a
// throwaway database. Run: npm run test:flat-sale
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-sale-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const watch = await import("../lib/nexus/flats/watch.ts");
const sale = await import("../lib/nexus/flats/sale.ts");
const cea = await import("../lib/nexus/flats/cea.ts");
const { HdbFlatConnector } = await import("../lib/nexus/connectors/adapters/flats/hdb-flat.connector.ts");
const { flatsSection } = await import("../lib/nexus/brief/sections.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

watch.setFlatFetchForTests(async () =>
  new Response(
    JSON.stringify({
      ok: true,
      label: "5-Room at Choa Chu Kang Ave 5",
      parsed: { town: "CHOA CHU KANG", flatType: "5 ROOM", street: "CHOA CHU KANG AVE 5", block: "487A" },
      latestMonth: "2026-11",
      sale: { basis: "street", windowMonths: 12, range: { median: 690000, p25: 653750, p75: 712375, n: 44 }, comparables: [{ month: "2026-10", block: "487A", street: "CHOA CHU KANG AVE 5", storey: "01 TO 03", sqm: 113, remainingLease: "88 years 09 months", price: 630000 }] },
      trend: [],
      rent: { basis: "street", windowMonths: 12, range: { median: 3100, p25: 2775, p75: 3300, n: 19 } },
      asking: null,
      note: "Indicative only, based on HDB resale transactions.",
      source: "HDB",
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  )
);

const WS = "ws_sale";
const ctx = { workspaceId: WS, userId: "u1", connectionId: "public_virtual", credentials: {} };
const flat = new HdbFlatConnector();
const D = (s) => new Date(`${s}T01:00:00Z`); // 09:00 in Singapore

try {
  await check("start: valuation gives the asking band, the flat is watched, stage PREPARE with HDB links; one sale at a time", async () => {
    const out = await flat.executeTool("flat.sell_start", ctx, { flat: "blk 487A choa chu kang ave 5 5 room" });
    assert.equal(out.success, true, JSON.stringify(out.error));
    assert.equal(out.data.stage, "PREPARE");
    assert.equal(out.data.valueLine, "5-Room at Choa Chu Kang Ave 5: recent buyers paid $653,750 to $712,375 (middle $690,000)");
    assert.deepEqual(out.data.asking, { low: 653750, high: 712375, price: 690000 });
    assert.ok(out.data.checklist.some((i) => /Intent to Sell/.test(i.step) && i.link === sale.LINKS.hdbPortal));
    assert.ok(out.data.checklist.some((i) => /PropertyGuru|agent/.test(i.step)));
    assert.match(out.data.listingText, /5-room HDB flat for sale at Blk 487A Choa Chu Kang Ave 5/);
    assert.match(out.data.listingText, /Asking \$690,000/);
    assert.equal(await prisma.flatWatch.count({ where: { workspaceId: WS } }), 1);
    const again = await flat.executeTool("flat.sell_start", ctx, { flat: "blk 487A choa chu kang ave 5 5 room" });
    assert.equal(again.success, false);
    assert.match(again.error.message, /already have a sale in progress/);
  });

  await check("intent, 7-day rule, offer starts the 21-day OTP timer; option fee limits", async () => {
    await sale.updateSale(WS, "asking", { amount: 705000 }, D("2026-11-10"));
    await sale.updateSale(WS, "intent_registered", { date: "2026-11-10" }, D("2026-11-10"));
    let s = await sale.activeSale(WS);
    assert.equal(s.stage, "LIST");
    assert.equal(s.askingPrice, 705000);
    const wait = sale.deadlines(s, D("2026-11-12"));
    assert.equal(wait[0].key, "intent_wait");
    assert.equal(wait[0].dueAt, "2026-11-17");
    await assert.rejects(sale.updateSale(WS, "offer", { amount: 700000, optionFee: 1000, date: "2026-11-14" }, D("2026-11-14")), /7 days after the Intent to Sell/);
    await assert.rejects(sale.updateSale(WS, "offer", { amount: 700000, optionFee: 5000, date: "2026-11-20" }, D("2026-11-20")), /between \$1 and \$1,000/);
    await sale.updateSale(WS, "listed", { where: "hdb_portal", date: "2026-11-11" }, D("2026-11-11"));
    const off = await flat.executeTool("flat.sale_update", ctx, { event: "offer", amount: 695000, optionFee: 1000, date: "2026-11-20" });
    assert.equal(off.success, true, JSON.stringify(off.error));
    assert.equal(off.data.stage, "OFFER");
    assert.deepEqual(off.data.offer, { amount: 695000, optionFee: 1000, otpGranted: "2026-11-20", otpExpires: "2026-12-11", exercised: null });
  });

  await check("deadlines, brief line and Telegram reminders: 2 days before and on the day, each only once", async () => {
    let s = await sale.activeSale(WS);
    const d = sale.deadlines(s, D("2026-12-09"));
    assert.equal(d[0].key, "otp");
    assert.equal(d[0].daysLeft, 2);
    const brief = await flatsSection({ workspaceId: WS, userId: "u1", date: "2026-12-09", since: new Date(), now: D("2026-12-09"), deps: {} });
    assert.equal(brief.state, "ok");
    assert.match(brief.items[0], /^Selling 5-Room at Choa Chu Kang Ave 5: stage offer; buyer's last day to exercise the Option to Purchase in 2 day\(s\) \(2026-12-11\)\.$/);
    assert.deepEqual(await sale.dueNudges(WS, D("2026-12-09")), ["In 2 days (2026-12-11): buyer's last day to exercise the Option to Purchase (5-Room at Choa Chu Kang Ave 5)."]);
    assert.deepEqual(await sale.dueNudges(WS, D("2026-12-09")), [], "not sent twice");
    assert.deepEqual(await sale.dueNudges(WS, D("2026-12-10")), [], "nothing the day between");
    assert.deepEqual(await sale.dueNudges(WS, D("2026-12-11")), ["Today: buyer's last day to exercise the Option to Purchase (5-Room at Choa Chu Kang Ave 5)."]);
  });

  await check("exercise starts the 7-day resale application timer; submission, acceptance, completion close the sale and the watch", async () => {
    const ex = await flat.executeTool("flat.sale_update", ctx, { event: "otp_exercised", date: "2026-12-05" });
    assert.equal(ex.data.stage, "PAPERWORK");
    const s = await sale.activeSale(WS);
    assert.equal(sale.deadlines(s, D("2026-12-06"))[0].key, "resale_app");
    assert.equal(sale.deadlines(s, D("2026-12-06"))[0].dueAt, "2026-12-12");
    assert.ok(ex.data.checklist.some((i) => /within 7 days/i.test(i.step)));
    assert.ok(ex.data.checklist.some((i) => /never touches the accounts/.test(i.step)), "money is explained, not handled");
    await flat.executeTool("flat.sale_update", ctx, { event: "application_submitted", date: "2026-12-08" });
    await flat.executeTool("flat.sale_update", ctx, { event: "hdb_accepted", date: "2026-12-20" });
    await flat.executeTool("flat.sale_update", ctx, { event: "completion_date", date: "2027-02-15" });
    const st = await flat.executeTool("flat.sale_status", ctx, {});
    assert.equal(st.data.deadlines[0].key, "completion");
    const done = await flat.executeTool("flat.sale_update", ctx, { event: "completed", amount: 698000, date: "2027-02-15" });
    assert.equal(done.data.open, false);
    assert.match(done.data.message, /buying side/);
    assert.equal(await prisma.flatWatch.count({ where: { workspaceId: WS } }), 0, "the watch is removed after the sale");
    const closed = await prisma.flatSale.findFirst({ where: { workspaceId: WS } });
    assert.equal(closed.stage, "CLOSED");
    assert.equal(closed.finalPrice, 698000);
    assert.ok(JSON.parse(closed.notesJson).length >= 8, "every step left a note");
    const none = await flat.executeTool("flat.sale_status", ctx, {});
    assert.equal(none.data.open, false);
  });

  await check("CEA agent check: by registration number (filter) or name (search), current flag from the end date", async () => {
    const urls = [];
    cea.setCeaFetchForTests(async (url) => {
      urls.push(url);
      return new Response(
        JSON.stringify({
          success: true,
          result: {
            records: [
              { salesperson_name: "TAN AH KOW", registration_no: "R012345A", registration_start_date: "2015-01-01", registration_end_date: "2026-12-31", estate_agent_name: "EXAMPLE REALTY PTE. LTD.", estate_agent_license_no: "L3000000A" },
              { salesperson_name: "TAN AH KOW BENJAMIN", registration_no: "R099999Z", registration_start_date: "2010-01-01", registration_end_date: "2024-12-31", estate_agent_name: "OLD AGENCY", estate_agent_license_no: "L3000001B" },
            ],
          },
        }),
        { status: 200 }
      );
    });
    const byReg = await cea.checkAgent("r012345a", D("2026-11-10"));
    assert.match(decodeURIComponent(urls[0]), /filters=\{"registration_no":"R012345A"\}/);
    const byName = await cea.checkAgent("Tan Ah Kow", D("2026-11-10"));
    assert.match(urls[1], /[?&]q=Tan(\+|%20)Ah(\+|%20)Kow/);
    assert.deepEqual(byName.matches.map((m) => [m.registrationNo, m.current]), [["R012345A", true], ["R099999Z", false]]);
    assert.equal(byReg.source, "CEA Public Register via data.gov.sg");
    const tool = await flat.executeTool("flat.check_agent", ctx, { agent: "R012345A" });
    assert.equal(tool.data.found, true);
    await assert.rejects(cea.checkAgent("ab"), /name or CEA registration number/);
    cea.setCeaFetchForTests(null);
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
