// Checks the trade pack shell and the Interior Design Pack on a throwaway database: the switch,
// who may use it, the jobs, the starter sentences reaching the right helper, the pack rules
// reaching the agents (with a fake AI that only records what it is sent), the price list lookup,
// and a progress invoice with "who has not paid". No network and no real AI calls.
// All people, businesses and prices here are SYNTHETIC test data. Run: npm run test:trade-packs
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-packs-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
// This fixture exercises all seven packs together. Only legacy exposes the full catalogue.
process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE = "legacy";
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";
process.env.NEXUS_BRAIN_FOLDER = "off";
const WORK = path.join(TMP, "work");
fs.mkdirSync(WORK, { recursive: true });
process.chdir(WORK); // the Second Brain keeps its files under <cwd>/data

const { prisma } = await import("../lib/prisma.ts");
const packs = await import("../lib/nexus/packs/packs.ts");
const { INTERIOR_DESIGN_PACK } = await import("../lib/nexus/packs/interior-design.ts");
const { smallBusinessAgentFor } = await import("../lib/nexus/router/small-business-intent.ts");
const { isSafetyRequest } = await import("../lib/nexus/router/safety-intent.ts");
const { deployNewCatalogueAgents } = await import("../lib/workspaces/agent.service.ts");
const { connectionService } = await import("../lib/ai/connection.service.ts");
const { nexusBotRegistry } = await import("../lib/nexus/nexusbot/index.ts");
const { secondBrainStore } = await import("../lib/nexus/second-brain/store.ts");
const { secondBrainSearchPriceListTool, PRICE_LIST_MAX_RESULTS } = await import("../lib/ai/tools/implementations/second-brain.tool.ts");
const { toolRegistry } = await import("../lib/ai/tools/registry.ts");
const { PayNowInvoicesConnector } = await import("../lib/nexus/connectors/adapters/invoices/paynow-invoices.connector.ts");
const inv = await import("../lib/nexus/invoices/invoices.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const now = new Date();
const trialEndsAt = new Date(now.getTime() + 72 * 3600 * 1000);
async function makeUser(id) {
  return prisma.user.create({ data: { id, firebaseUid: `fb_${id}`, email: `${id}@nexus.test`, accessStatus: "ACTIVE", trialStartedAt: now, trialEndsAt } });
}
const owner = await makeUser("usr_pack_owner");
const manager = await makeUser("usr_pack_manager");
const member = await makeUser("usr_pack_member");
const ws = await prisma.workspace.create({ data: { name: "Demo Interiors", slug: "demo-interiors", type: "BUSINESS", ownerId: owner.id } });
const other = await prisma.workspace.create({ data: { name: "Other", slug: "other-packs", type: "BUSINESS", ownerId: owner.id } });
for (const [userId, role] of [[owner.id, "OWNER"], [manager.id, "MANAGER"], [member.id, "MEMBER"]]) {
  await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId, role } });
}
await prisma.workspaceMember.create({ data: { workspaceId: other.id, userId: owner.id, role: "OWNER" } });

/** Every piece of text a user can read in the pack. */
function packText(def) {
  return [
    def.name,
    def.oneLine,
    def.dataNote,
    ...def.jobs.flatMap((j) => [j.title, j.what, j.starter, j.extra?.label ?? "", j.extra?.starter ?? ""]),
    ...def.templates.flatMap((t) => [t.title, t.body]),
    ...def.checklists.flatMap((c) => [c.title, ...c.items]),
    ...def.notIncluded,
    ...def.rules,
    def.context,
  ].join("\n");
}

/** What each pack in this build must have: name, jobs (id:agent:routedBy) and key "must not" rules. */
const EXPECTED_PACKS = {
  interior_design: {
    name: "Interior Design Pack",
    jobs: ["quote:quote_proposal_writer:rules", "progress_invoice:finance:ai", "client_reply:customer_reply_helper:rules"],
    rules: [/Never set, estimate or suggest a price/, /Never state an HDB, BCA, town council or permit rule as fact/],
  },
  renovation_contractor: {
    name: "Contractor and Renovation Pack",
    jobs: ["quote:quote_proposal_writer:rules", "progress_claim:finance:ai", "progress_update:email_writer:rules"],
    rules: [/Never set, estimate or suggest a price/, /Never state a BCA, HDB, URA, town council, permit or safety rule as fact/, /Never say photos are attached/],
  },
  property_agent: {
    name: "Property Agent Pack",
    jobs: ["listing_post:post_writer:rules", "enquiry_reply:customer_reply_helper:rules", "viewing_follow_up:email_writer:rules"],
    rules: [/Never set, estimate or suggest a price, rent, valuation/, /Never state a CEA, HDB, URA, IRAS, stamp duty, loan or eligibility rule as fact/, /race, religion or nationality/],
  },
  car_workshop: {
    name: "Car Workshop Pack",
    jobs: ["repair_quote:quote_proposal_writer:rules", "invoice:finance:ai", "service_reminder:email_writer:rules"],
    rules: [/Never set, estimate or suggest a price, labour rate/, /Never diagnose a fault as certain/, /Never state an LTA, inspection, road tax, COE or insurance rule as fact/],
  },
  car_dealer: {
    name: "Car Dealer Pack",
    jobs: ["listing_post:post_writer:rules", "enquiry_reply:customer_reply_helper:rules", "test_drive_follow_up:email_writer:rules"],
    rules: [/Never set, estimate or suggest a price, depreciation/, /Never state a COE, ARF, PARF, road tax, loan or LTA rule or amount as fact/, /accident history/],
  },
  insurance_agent: {
    name: "Insurance Agent Pack",
    jobs: ["review_booking:email_writer:rules", "client_reply:customer_reply_helper:rules", "after_meeting:email_writer:rules"],
    rules: [/Never recommend, compare, rank or suggest a policy/, /Never state a premium, sum assured/, /Never promise that a claim will be paid/, /NRIC numbers, policy numbers, bank details or health details/],
  },
  barber: {
    name: "Barber Pack",
    jobs: ["shop_post:post_writer:rules", "booking_reply:customer_reply_helper:rules", "win_back:email_writer:rules"],
    rules: [/Never set, estimate or suggest a price, discount or offer/, /Never confirm a booking slot/, /Never write health or medical claims/, /Never invent reviews/],
  },
};

try {
  await check("the shell lists every pack in order, all off by default, with no jobs until one is on", async () => {
    assert.deepEqual(packs.TRADE_PACKS.map((p) => p.key), Object.keys(EXPECTED_PACKS), "the packs in this build, in page order");
    const list = await packs.listPacks(ws.id);
    assert.equal(list.length, Object.keys(EXPECTED_PACKS).length);
    assert.equal(list[0].name, "Interior Design Pack");
    assert.deepEqual(list[0].jobTitles, ["Write a quote", "Make a progress invoice", "Reply to a difficult client message"]);
    for (const p of list) {
      assert.equal(p.name, EXPECTED_PACKS[p.key].name);
      assert.equal(p.enabled, false, `${p.key} is off by default`);
      assert.deepEqual(p.jobs, [], `${p.key}: no jobs while off`);
      assert.equal(p.jobTitles.length, 3, `${p.key} names its three jobs`);
      assert.equal(p.rules, undefined, "agent rules are not sent to the page");
      assert.equal(p.context, undefined, "agent context is not sent to the page");
    }
    assert.ok(!list.some((p) => /safety/i.test(p.key)), "Site Safety keeps its own page and switch");
  });

  await check("only an owner, admin or manager can switch a pack; unknown packs are refused", async () => {
    await assert.rejects(() => packs.setPackEnabled(ws.id, member.id, "interior_design", true), /do not have permission/);
    assert.equal((await packs.listPacks(ws.id))[0].enabled, false, "a member's try changed nothing");
    await assert.rejects(() => packs.setPackEnabled(other.id, member.id, "interior_design", true), /do not have access/);
    await assert.rejects(() => packs.setPackEnabled(ws.id, owner.id, "space_station", true), /does not have that pack/);
    const after = await packs.setPackEnabled(ws.id, manager.id, "interior_design", true);
    assert.equal(after[0].enabled, true, "a manager can switch it on");
    const row = await prisma.tradePackSettings.findUnique({ where: { workspaceId_packKey: { workspaceId: ws.id, packKey: "interior_design" } } });
    assert.equal(row.enabledBy, manager.id, "who switched it on is kept");
  });

  await check("switched on: three jobs; other workspaces stay off", async () => {
    const [pack] = await packs.listPacks(ws.id);
    assert.equal(pack.jobs.length, 3);
    assert.deepEqual(pack.jobs.map((j) => j.id), ["quote", "progress_invoice", "client_reply"]);
    assert.equal(pack.jobs[1].extra.label, "Who has not paid");
    assert.ok(pack.templates.length >= 5 && pack.checklists[0].title === "Before you send a quote");
    assert.equal((await packs.listPacks(other.id))[0].enabled, false);
    assert.deepEqual(await packs.enabledPackKeys(other.id), []);
  });

  await check("each job says whether its helper is running in the team", async () => {
    const before = await packs.listPacks(ws.id);
    assert.ok(before[0].jobs.every((j) => j.agentReady === false), "no agents deployed yet");
    await deployNewCatalogueAgents(ws.id, owner.id);
    const ready = await packs.listPacks(ws.id);
    assert.ok(ready[0].jobs.every((j) => j.agentReady === true), "the catalogue agents are deployed");
    await prisma.agentDeployment.updateMany({ where: { workspaceId: ws.id, agentDefinition: { key: { in: ["finance", "personal_finance"] } } }, data: { status: "PAUSED" } });
    const paused = await packs.listPacks(ws.id);
    assert.equal(paused[0].jobs.find((j) => j.id === "progress_invoice").agentReady, false, "paused invoice helpers are flagged");
    assert.equal(paused[0].jobs.find((j) => j.id === "quote").agentReady, true);
    await prisma.agentDeployment.updateMany({ where: { workspaceId: ws.id, status: "PAUSED" }, data: { status: "DEPLOYED" } });
  });

  await check("every pack: starter sentences reach the right helper and never the safety agent", async () => {
    for (const def of packs.TRADE_PACKS) {
      const want = EXPECTED_PACKS[def.key];
      assert.deepEqual(def.jobs.map((j) => `${j.id}:${j.agentKey}:${j.routedBy}`), want.jobs, `${def.key} jobs`);
      for (const job of def.jobs) {
        const starters = [job.starter, ...(job.extra ? [job.extra.starter] : [])];
        for (const s of starters) {
          assert.equal(isSafetyRequest(s.toLowerCase()), false, `not a safety request: ${s}`);
          const routed = smallBusinessAgentFor(s.toLowerCase());
          if (job.routedBy === "rules") assert.equal(routed, job.agentKey, s);
          else assert.equal(routed, undefined, `left to the AI router (invoices go to finance): ${s}`);
        }
        assert.match(job.starter, /\[[^\]]+\]/, `${def.key}/${job.id}: the starter has gaps for the user`);
        for (const key of packs.jobAgentKeys(job)) assert.ok(nexusBotRegistry.has(key), `agent exists: ${key}`);
        assert.ok(def.agents.includes(job.agentKey), `${def.key}: the agent doing ${job.id} gets the pack rules`);
      }
    }
  });

  await check("every pack's text: example layouts with gaps, no made-up prices, no rule claims, nothing sent", async () => {
    for (const def of packs.TRADE_PACKS) {
      const text = packText(def);
      assert.doesNotMatch(text, /\$\s?\d/, `${def.key}: no dollar figures anywhere in the pack`);
      assert.doesNotMatch(text, /(?<!\d)(?!100\s?%)\d+(\.\d+)?\s?%/, `${def.key}: no made-up percentages (only "add up to 100%")`);
      assert.doesNotMatch(text, /\b(compliant|compliance|approved by|passes)\b/i, `${def.key}: no compliance claims`);
      assert.doesNotMatch(text, /\b(S\d{7}[A-Z]|[89]\d{3} ?\d{4})\b/, `${def.key}: no NRIC or phone numbers`);
      assert.doesNotMatch(text, /\b(we|nexus) (sent|will send|sends)\b/i, `${def.key}: never says NEXUS sends`);
      assert.match(def.context, /Singapore/, `${def.key}: the context is Singapore`);
      assert.ok(def.rules.length >= 3 && def.rules.every((r) => /^Never |^For |^Extra |^When |^Use |^Any /.test(r)), `${def.key}: rules are plain "must not" lines`);
      assert.ok(def.notIncluded.some((x) => /^Sending anything/.test(x)), `${def.key}: says you send everything yourself`);
      assert.match(def.dataNote, /AI service you chose in AI Setup/, `${def.key}: the data note says where the text goes`);
      for (const t of def.templates.filter((x) => !x.id.startsWith("reply_"))) assert.match(t.body, /^EXAMPLE LAYOUT\./, `${def.key}/${t.id} is labelled as an example`);
      for (const t of def.templates) assert.match(t.body, /\[[^\]]+\]/, `${def.key}/${t.id} has gaps to fill`);
      for (const t of def.templates.filter((x) => /defect|complaint|claim_ack/.test(x.id))) {
        assert.doesNotMatch(t.body, /refund|our fault|compensat|will be paid|approved/i, `${def.key}/${t.id} only acknowledges`);
      }
      for (const agent of def.agents) assert.ok(nexusBotRegistry.has(agent), `${def.key}: rules go to a real agent: ${agent}`);
      for (const re of EXPECTED_PACKS[def.key].rules) assert.match(def.rules.join("\n"), re, `${def.key} rule ${re}`);
      assert.equal(new Set(def.templates.map((t) => t.id)).size, def.templates.length, `${def.key}: template ids are unique`);
    }
    assert.match(INTERIOR_DESIGN_PACK.dataNote, /searches only the files in your NEXUS Brain folder, and short matching parts of them go to that AI service/, "the data note says price list lookups send only NEXUS Brain folder excerpts to the AI");
    assert.match(INTERIOR_DESIGN_PACK.templates.find((t) => t.id === "reply_defect").body, /look into it/);
    for (const def of packs.TRADE_PACKS.filter((d) => d.jobs.some((j) => j.agentKey === "quote_proposal_writer"))) {
      assert.match(def.dataNote, /searches only the files in your NEXUS Brain folder/, `${def.key}: quote packs explain the price list lookup`);
    }
  });

  await check("every pack's rules reach only that pack's agents, and only while it is on", async () => {
    for (const def of packs.TRADE_PACKS) {
      const heading = def.name.toUpperCase();
      for (const agent of def.agents) {
        const text = packs.packRulesText([def.key], agent);
        assert.ok(text.startsWith(heading), `${def.key} rules reach ${agent}`);
        assert.ok(text.includes(def.context), `${def.key}: ${agent} is told who the user is`);
      }
      assert.equal(packs.packRulesText([def.key], "travel_planning"), "", `${def.key}: not for unrelated agents`);
      assert.equal(packs.packRulesText([], def.agents[0]), "", `${def.key}: nothing while off`);
    }
  });

  await check("pack rules: added for the pack's agents while on, never for others or other workspaces", async () => {
    const rules = await packs.packRulesForAgent(ws.id, "quote_proposal_writer");
    assert.match(rules, /^INTERIOR DESIGN PACK/);
    assert.match(rules, /Never set, estimate or suggest a price/);
    assert.match(rules, /Never state an HDB, BCA, town council or permit rule as fact/);
    assert.match(await packs.packRulesForAgent(ws.id, "customer_reply_helper"), /only acknowledges/);
    assert.equal(await packs.packRulesForAgent(ws.id, "travel_planning"), "");
    assert.equal(await packs.packRulesForAgent(other.id, "quote_proposal_writer"), "");
    assert.equal(await packs.packRulesForAgent(ws.id, undefined), "");
    assert.equal(packs.packRulesText(["interior_design", "unknown_pack"], "finance").split("INTERIOR DESIGN PACK").length, 2, "one block, unknown keys ignored");
  });

  await check("the agents really receive the pack rules (fake AI records the instructions)", async () => {
    const sent = [];
    const original = connectionService.resolveActiveProvider;
    connectionService.resolveActiveProvider = async () => ({
      supportsTools: false,
      model: "fake-model",
      config: {},
      adapter: {
        generate: async (messages) => {
          sent.push(messages[0].content);
          return { text: "Draft only. Check every price before you send it." };
        },
      },
    });
    try {
      const run = (workspaceId, key) =>
        nexusBotRegistry.get(key).execute({ userId: owner.id, workspaceId, agentKey: key, task: "Write a quote for [client name]. My prices: [item] $[price]." });
      const out = await run(ws.id, "quote_proposal_writer");
      assert.equal(out.status, "COMPLETED");
      assert.match(sent[0], /TRADE PACK RULES/);
      assert.match(sent[0], /Never set, estimate or suggest a price/);
      assert.match(sent[0], /second_brain\.search_price_list/, "the quote writer is told about the saved price list");
      await run(other.id, "quote_proposal_writer");
      assert.doesNotMatch(sent[1], /TRADE PACK RULES/, "no pack in the other workspace");
      await run(ws.id, "customer_reply_helper");
      assert.match(sent[2], /TRADE PACK RULES/);
      assert.match(sent[2], /Needs your decision:/, "the reply helper still flags defects and refunds");
    } finally {
      connectionService.resolveActiveProvider = original;
    }
  });

  await check("every other pack, switched on in its own workspace: each job's agent receives that pack's rules", async () => {
    const sent = [];
    const original = connectionService.resolveActiveProvider;
    connectionService.resolveActiveProvider = async () => ({
      supportsTools: false,
      model: "fake-model",
      config: {},
      adapter: {
        generate: async (messages) => {
          sent.push(messages[0].content);
          return { text: "Draft only. You check it and send it yourself." };
        },
      },
    });
    try {
      for (const def of packs.TRADE_PACKS.filter((d) => d.key !== "interior_design")) {
        const slug = `demo-${def.key.replace(/_/g, "-")}`;
        const w = await prisma.workspace.create({ data: { name: `Demo ${def.name}`, slug, type: "BUSINESS", ownerId: owner.id } });
        await prisma.workspaceMember.create({ data: { workspaceId: w.id, userId: owner.id, role: "OWNER" } });
        await packs.setPackEnabled(w.id, owner.id, def.key, true);
        const heading = `${def.name.toUpperCase()} (switched on by the owner)`;
        for (const job of def.jobs) {
          sent.length = 0;
          const out = await nexusBotRegistry.get(job.agentKey).execute({ userId: owner.id, workspaceId: w.id, agentKey: job.agentKey, task: job.starter });
          assert.equal(out.status, "COMPLETED", `${def.key}/${job.id} ran`);
          assert.ok(sent[0].includes("TRADE PACK RULES") && sent[0].includes(heading), `${def.key}/${job.id}: ${job.agentKey} got the pack rules`);
          assert.ok(sent[0].includes(def.rules[0]), `${def.key}/${job.id}: the first rule is in the instructions`);
          assert.ok(!sent[0].includes("INTERIOR DESIGN PACK"), `${def.key}/${job.id}: no other pack's rules`);
        }
        await packs.setPackEnabled(w.id, owner.id, def.key, false);
        assert.equal(await packs.packRulesForAgent(w.id, def.jobs[0].agentKey), "", `${def.key}: the rules are gone when it is off`);
      }
    } finally {
      connectionService.resolveActiveProvider = original;
    }
  });

  await check("the quote writer's price list lookup sees only NEXUS Brain folder files, at most 5 results", async () => {
    const src = fs.readFileSync(path.join(PROJECT, "lib/nexus/nexusbot/agents/quote_proposal_writer.ts"), "utf8");
    const allowed = Array.from(src.match(/allowedToolKeys: \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)).map((m) => m[1]);
    assert.deepEqual(allowed, ["calculator", "get_current_datetime", "second_brain.search_price_list"], "no general Second Brain search");
    assert.ok(toolRegistry.get("second_brain.search_price_list"), "the narrow tool is registered");
    const lookup = (workspaceId, limit) =>
      secondBrainSearchPriceListTool.execute({ workspaceId, userId: owner.id }, { query: "kitchen cabinet price per foot run", limit });

    assert.equal((await lookup(ws.id, 3)).matchCount, 0, "nothing in the Brain folder yet: nothing found");
    // An ordinary Second Brain upload (not from the Brain folder) in the same workspace.
    await secondBrainStore.ingestDocument({
      workspaceId: ws.id,
      userId: owner.id,
      title: "SYNTHETIC private notes",
      sourceType: "FILE_UPLOAD",
      fileFormat: "txt",
      buffer: Buffer.from("SYNTHETIC private notes. Kitchen cabinet price per foot run quoted by a rival: 999."),
    });
    assert.equal((await lookup(ws.id, 3)).matchCount, 0, "a non-Brain-folder file is never returned");

    // Files synced from the NEXUS Brain folder (rows as the folder sync writes them).
    async function folderFile(relPath, text) {
      const doc = await secondBrainStore.ingestDocument({
        workspaceId: ws.id,
        userId: owner.id,
        title: relPath.replace(/\.txt$/, ""),
        sourceType: "FILE_UPLOAD",
        fileFormat: "txt",
        buffer: Buffer.from(text),
        collection: "NEXUS Brain folder",
        tags: ["nexus-brain-folder"],
      });
      await prisma.brainFolderFile.create({
        data: { workspaceId: ws.id, relPath, sizeBytes: text.length, mtimeMs: Date.now(), documentId: doc.id, ownsDocument: true, status: "SYNCED" },
      });
    }
    await folderFile("SYNTHETIC price list.txt", "SYNTHETIC price list for tests. Kitchen cabinet per foot run: 210. Bathroom waterproofing per square metre: 35.");
    const found = await lookup(ws.id, 3);
    assert.equal(found.matchCount, 1, "only the Brain folder price list is found");
    assert.equal(found.results[0].title, "SYNTHETIC price list", "the answer names the file");
    assert.match(found.results[0].excerpt, /210/);
    assert.doesNotMatch(JSON.stringify(found), /999|private notes/, "nothing from the other upload reaches the AI");

    for (let i = 1; i <= 7; i += 1) await folderFile(`SYNTHETIC supplier ${i}.txt`, `SYNTHETIC supplier ${i}. Kitchen cabinet per foot run: ${200 + i}.`);
    assert.equal(PRICE_LIST_MAX_RESULTS, 5);
    assert.equal((await lookup(ws.id, 50)).matchCount, 5, "the cap holds when the AI asks for 50");
    assert.equal((await lookup(ws.id, undefined)).matchCount, 5, "the cap holds with no limit given");
    assert.equal((await lookup(ws.id, 2)).matchCount, 2, "a smaller limit is respected");
    assert.equal((await lookup(other.id, 3)).matchCount, 0, "another workspace cannot see it");
  });

  await check("progress invoice: exact amount, listed as unpaid when late; still there after the pack is off", async () => {
    await inv.saveInvoiceSettings(ws.id, { businessName: "Demo Interiors", proxyType: "UEN", proxyValue: "201234567A" });
    const c = new PayNowInvoicesConnector();
    const ctx = { workspaceId: ws.id, userId: owner.id };
    const made = await c.executeTool("invoice.create", ctx, {
      customerName: "Test Client A",
      items: [{ description: "Progress payment 2 of 3: carpentry", unitPrice: 4800 }],
      dueInDays: 7,
    });
    assert.equal(made.success, true);
    assert.match(made.data.total, /^\$4,?800\.00$/);
    assert.match(made.data.message, /has not sent it to the customer/);
    const [row] = await inv.findInvoices(ws.id, made.data.number);
    assert.equal(row.total, 4800);
    const late = new Date(Date.now() + 10 * 86400000);
    assert.equal(inv.dueText(row, inv.sgToday(late)).text, "3 days overdue");
    const unpaid = await c.executeTool("invoice.unpaid", ctx, {});
    assert.equal(unpaid.data.count, 1);
    await packs.setPackEnabled(ws.id, owner.id, "interior_design", false);
    const [off] = await packs.listPacks(ws.id);
    assert.equal(off.enabled, false);
    assert.deepEqual(off.jobs, [], "the jobs are gone");
    assert.equal(await packs.packRulesForAgent(ws.id, "quote_proposal_writer"), "", "the rules are gone");
    assert.equal((await inv.listInvoices(ws.id)).length, 1, "the invoice is still there");
  });
} finally {
  await prisma.$disconnect();
  process.chdir(PROJECT);
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
