// Checks the FairPrice shopping list: saved items, de-duplication, tick/remove/clear, FairPrice links,
// the weekly reminder (once per week, Singapore time) and the daily brief section. Throwaway database,
// no network. Run: npm run test:shopping-list
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-shop-list-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const list = await import("../lib/nexus/groceries/list.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { filterConnectorToolKeysForRole } = await import("../lib/nexus/connectors/agent-tool-access.ts");
const { shoppingSection } = await import("../lib/nexus/brief/sections.ts");
const rules = await import("../lib/nexus/brief/rules.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const WS = "ws-shop-1";
const OTHER = "ws-shop-2";
const grocery = connectorRegistry.get("lifestyle_shopping");
const ctx = { workspaceId: WS, userId: "u1", connectionId: "public", credentials: {} };
const run = (toolKey, input = {}, c = ctx) => grocery.executeTool(toolKey, c, input);

try {
  await check("chat tools add items, de-duplicate by name and keep each workspace separate", async () => {
    const r = await run("groceries.list_add", { items: ["eggs", { name: "Meiji fresh milk", quantity: "2 cartons" }, "  EGGS  "] });
    assert.equal(r.success, true, JSON.stringify(r.error));
    assert.deepEqual(r.data.added, ["eggs", "Meiji fresh milk"]);
    assert.deepEqual(r.data.toBuy, ["EGGS", "Meiji fresh milk (2 cartons)"], "second 'EGGS' updated the same item");
    const other = await run("groceries.list_show", {}, { ...ctx, workspaceId: OTHER });
    assert.deepEqual(other.data.toBuy, [], "another workspace sees nothing");
    assert.match(r.data.note, /cannot see FairPrice prices/);
  });

  await check("tick off, put back, remove and clear", async () => {
    await run("groceries.list_add", { items: ["bread", "bananas"] });
    let r = await run("groceries.list_tick", { items: ["milk", "bread"] });
    assert.deepEqual(r.data.changed.sort(), ["Meiji fresh milk", "bread"], "'milk' matches the only milk item");
    assert.deepEqual(r.data.bought.sort(), ["Meiji fresh milk (2 cartons)", "bread"]);
    r = await run("groceries.list_tick", { items: ["bread"], done: false });
    assert.ok(r.data.toBuy.includes("bread"), "bread back on the list");
    r = await run("groceries.list_remove", { items: ["bananas", "caviar"] });
    assert.deepEqual(r.data.removed, ["bananas"]);
    assert.deepEqual(r.data.notFound, ["caviar"]);
    r = await run("groceries.list_clear", {});
    assert.equal(r.data.cleared, 1, "only the ticked-off milk is cleared");
    assert.deepEqual(r.data.toBuy.sort(), ["EGGS", "bread"]);
    await run("groceries.list_add", { items: ["eggs"] });
    assert.equal((await list.listItems(WS)).length, 2);
  });

  await check("FairPrice links: one search per item still to buy, nothing for bought items", async () => {
    await run("groceries.list_add", { items: ["kaya & butter"] });
    await run("groceries.list_tick", { items: ["bread"] });
    const r = await run("groceries.list_fairprice", {});
    assert.equal(r.success, true);
    assert.equal(r.data.count, 2);
    assert.deepEqual(r.data.links.map((l) => l.url), [
      "https://www.fairprice.com.sg/search?query=eggs",
      "https://www.fairprice.com.sg/search?query=kaya%20%26%20butter",
    ]);
    const empty = await run("groceries.list_fairprice", {}, { ...ctx, workspaceId: OTHER });
    assert.equal(empty.data.count, 0);
  });

  await check("weekly reminder: due once on the set day and time (Singapore), not before, not twice", async () => {
    const set = await run("groceries.list_reminder", { day: "sat", time: "9am" });
    assert.equal(set.success, true, JSON.stringify(set.error));
    assert.match(set.data.reminder, /Every Saturday at 09:00/);
    // Saturday 14 Nov 2026, 08:59 and 09:05 Singapore time (UTC+8).
    assert.equal(await list.dueShoppingReminder(WS, new Date("2026-11-14T00:59:00Z")), null, "too early");
    const due = await list.dueShoppingReminder(WS, new Date("2026-11-14T01:05:00Z"));
    assert.match(due, /Shopping list \(2\): eggs, kaya & butter/);
    assert.equal(await list.dueShoppingReminder(WS, new Date("2026-11-14T03:00:00Z")), null, "already sent today");
    assert.equal(await list.dueShoppingReminder(WS, new Date("2026-11-15T01:05:00Z")), null, "Sunday is not the day");
    assert.match(await list.dueShoppingReminder(WS, new Date("2026-11-21T02:00:00Z")), /Shopping list/, "next Saturday again");
    const bad = await run("groceries.list_reminder", { day: "someday" });
    assert.equal(bad.success, false);
    const off = await run("groceries.list_reminder", { off: true });
    assert.match(off.data.line, /off/);
    assert.equal(await list.dueShoppingReminder(WS, new Date("2026-11-28T02:00:00Z")), null);
  });

  await check("daily brief shows what is left to buy; tools only for everyday assistants", async () => {
    assert.ok(rules.BRIEF_SECTION_ORDER.includes("shopping"));
    const s = await shoppingSection({ workspaceId: WS, now: new Date() });
    assert.equal(s.state, "ok");
    assert.equal(s.title, "Shopping list");
    assert.match(s.items[0], /2 to buy: eggs, kaya & butter/);
    const empty = await shoppingSection({ workspaceId: OTHER, now: new Date() });
    assert.equal(empty.state, "empty");
    const keys = grocery.listTools().map((t) => t.key);
    assert.ok(keys.includes("groceries.list_add") && keys.includes("groceries.list_fairprice"));
    assert.deepEqual(filterConnectorToolKeysForRole("code", keys), []);
    assert.deepEqual(filterConnectorToolKeysForRole("daily_life", keys), keys);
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
