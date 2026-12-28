// Checks the Business Systems page: the 8 parts and their standard text, the 24 numbers counted from
// real rows (and the 5 that say "Not tracked yet"), Try it targets, who can tick and who can edit,
// the weekly reset, the 4-question AI setup with its checks and fallback, and the Monday brief part.
// Throwaway database, fake AI, no network. All people, businesses and amounts are SYNTHETIC.
// Run: npm run test:business-systems
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-business-systems-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const rules = await import("../lib/nexus/systems/rules.ts");
const kpis = await import("../lib/nexus/systems/kpis.ts");
const service = await import("../lib/nexus/systems/service.ts");
const { weekReport } = await import("../lib/nexus/money/week-report.ts");
const { smallBusinessAgentFor } = await import("../lib/nexus/router/small-business-intent.ts");
const { nexusBotRegistry } = await import("../lib/nexus/nexusbot/index.ts");
const sections = await import("../lib/nexus/brief/sections.ts");
const briefRules = await import("../lib/nexus/brief/rules.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const rejects = async (p, status, why) => {
  let err;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  assert.ok(err, `${why}: must fail`);
  assert.equal(err.status ?? err.statusCode, status, `${why}: status ${status}`);
};

// Tuesday 1 Dec 2026, 10:00 Singapore. This week started Monday 30 Nov.
const NOW = new Date("2026-12-01T02:00:00Z");
const NEXT_MONDAY = new Date("2026-12-07T02:00:00Z");
const day = (d) => new Date(`${d}T04:00:00Z`);
const trialEndsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
const mkUser = (id) => prisma.user.create({ data: { id, firebaseUid: `fb_${id}`, email: `${id}@nexus.test`, accessStatus: "ACTIVE", trialStartedAt: new Date(), trialEndsAt } });
const owner = await mkUser("bs_owner");
const admin = await mkUser("bs_admin");
const member = await mkUser("bs_member");
const ws = await prisma.workspace.create({ data: { name: "Demo Renovation", slug: "demo-reno-bs", type: "BUSINESS", ownerId: owner.id } });
const empty = await prisma.workspace.create({ data: { name: "Empty Shop", slug: "empty-bs", type: "BUSINESS", ownerId: owner.id } });
const personal = await prisma.workspace.create({ data: { name: "Home", slug: "home-bs", type: "PERSONAL", ownerId: owner.id } });
for (const w of [ws, empty, personal]) {
  for (const [userId, role] of [[owner.id, "OWNER"], [admin.id, "ADMIN"], [member.id, "MEMBER"]]) {
    await prisma.workspaceMember.create({ data: { workspaceId: w.id, userId, role, status: "ACTIVE" } });
  }
}

const kpi = (view, id) => view.systems.flatMap((s) => s.kpis).find((k) => k.id === id);

try {
  await check("8 parts in flow order, each with text, 3 numbers and a Try it; names and wording from the design", () => {
    assert.deepEqual(rules.SYSTEMS.map((s) => s.key), ["marketing", "sales", "product", "operations", "finance", "hr", "it", "legal"]);
    assert.deepEqual(rules.SYSTEMS.map((s) => s.name), ["Marketing", "Sales", "Product & Service", "Operations", "Finance", "HR", "IT", "Legal & Compliance"]);
    assert.equal(rules.systemDef("hr").plain, "Your people", "HR has a plain subtitle");
    assert.equal(rules.systemDef("it").plain, "Computers and apps", "IT has a plain subtitle");
    for (const s of rules.SYSTEMS) {
      assert.ok(s.defaults.purpose.length > 5 && s.defaults.purpose.length <= rules.MAX_PURPOSE);
      assert.equal(s.defaults.ownerRole, "You");
      assert.ok(s.defaults.routine.length >= 3);
      assert.equal(s.kpis.length, 3);
      assert.ok(s.tryIts.length >= 1 && s.tryIts.filter((t) => t.primary).length === 1, `${s.key} has one primary Try it`);
      rules.parseSystemText(s.defaults);
    }
    const all = rules.SYSTEMS.flatMap((s) => s.kpis);
    assert.equal(new Set(all).size, 24, "24 different numbers");
    assert.ok(!JSON.stringify(rules.SYSTEMS).includes("—"), "no em-dash");
  });

  await check("flowchart: 5 main parts in order, 2 return lines from Finance, HR/IT/Legal support every part", () => {
    assert.deepEqual(rules.MAIN_FLOW, ["marketing", "sales", "product", "operations", "finance"]);
    assert.deepEqual(rules.SUPPORT_SYSTEMS, ["hr", "it", "legal"]);
    const back = rules.FLOW_EDGES.filter((e) => e.back);
    assert.deepEqual(back.map((e) => [e.from, e.to, e.label]), [["finance", "marketing", "budget"], ["finance", "product", "costs and prices"]]);
    for (let i = 0; i < 4; i += 1) assert.ok(rules.FLOW_EDGES.some((e) => !e.back && e.from === rules.MAIN_FLOW[i] && e.to === rules.MAIN_FLOW[i + 1]));
    assert.equal(rules.FLOW_CAPTION_DEFAULT, "Tap a part to open it below.");
    assert.equal(rules.FLOW_CAPTIONS.hr, "HR supports every part of the business.");
  });

  await check("every Try it points at something that exists, and every starter fits the 300-character ask", () => {
    const pages = new Set(fs.readdirSync(path.join(PROJECT, "app/app/w/[workspaceId]")));
    for (const s of rules.SYSTEMS) {
      for (const t of s.tryIts) {
        if (t.kind === "page") {
          const page = t.page.split(/[?#]/)[0];
          assert.ok(pages.has(page), `${s.key}/${t.id}: page ${page} exists`);
        } else {
          assert.ok(t.starter.length < rules.MAX_STARTER, `${t.id} starter under 300 characters`);
          assert.ok(nexusBotRegistry.get(t.agentKey), `${t.id}: helper ${t.agentKey} is registered`);
        }
      }
    }
    assert.ok(rules.allStarters().length >= 9);
    assert.equal(rules.tryItHref("w1", rules.systemDef("sales").tryIts[0]), `/app/w/w1?ask=${encodeURIComponent(rules.STARTERS.quote)}`);
    assert.equal(rules.tryItHref("w1", rules.systemDef("marketing").tryIts[1]), "/app/w/w1/second-brain?tab=reels#reels-library");
    const reelPanel = fs.readFileSync(path.join(PROJECT, "app/app/w/[workspaceId]/second-brain/ReelLibraryPanel.tsx"), "utf8");
    assert.match(reelPanel, /id="reels-library"/);
  });

  await check("each chat starter is routed to the helper named on its card", () => {
    const expected = {
      post: "post_writer",
      quote: "quote_proposal_writer",
      followUp: "email_writer",
      reply: "customer_reply_helper",
      jobPost: "hr_helper",
      offerLetter: "hr_helper",
      leavePolicy: "hr_helper",
      contract: "legal_helper",
      pdpaNotice: "legal_helper",
    };
    for (const s of rules.SYSTEMS) {
      for (const t of s.tryIts.filter((x) => x.kind === "ask")) {
        if (t.agentKey === "finance") {
          // "Who has not paid me yet?" goes to the finance agent through the main router (invoice rule).
          assert.equal(smallBusinessAgentFor(t.starter), undefined);
          continue;
        }
        assert.equal(smallBusinessAgentFor(t.starter), expected[t.id], `"${t.starter}" -> ${expected[t.id]}`);
      }
    }
  });

  await check("a personal workspace has no Business Systems; the nav item is for business workspaces only", async () => {
    const v = await service.getSystemsPage(owner.id, personal.id, NOW);
    assert.equal(v.workspaceType, "PERSONAL");
    assert.deepEqual(v.systems, []);
    await rejects(service.applyStandardVersion(owner.id, personal.id), 409, "set up in a personal workspace");
    const nav = fs.readFileSync(path.join(PROJECT, "components/nexus/WorkspaceSubpageHeader.tsx"), "utf8");
    assert.match(nav, /isPersonal\s*\?\s*\[\]/);
    assert.match(nav, /label: "Business Systems"/);
  });

  await check("before setup: not set up, nothing counted; a member cannot set up", async () => {
    const v = await service.getSystemsPage(member.id, ws.id, NOW);
    assert.equal(v.setUp, false);
    assert.equal(v.canEdit, false);
    assert.ok(v.systems.every((s) => s.kpis.length === 0));
    await rejects(service.applyStandardVersion(member.id, ws.id), 403, "member uses the standard version");
  });

  await check("\"Use the standard version\" fills all 8 parts with the built-in text (no AI)", async () => {
    await service.applyStandardVersion(owner.id, ws.id);
    await service.applyStandardVersion(admin.id, empty.id);
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(v.setUp, true);
    assert.equal(v.canEdit, true);
    assert.equal(v.profile.draftSource, "DEFAULT");
    assert.equal(v.profile.briefOn, true, "Monday brief switch is on by default");
    assert.equal(v.systems.length, 8);
    for (const s of v.systems) {
      assert.deepEqual(s.text, rules.defaultText(s.key));
      assert.equal(s.kpis.length, 3);
    }
    assert.equal(await prisma.businessSystem.count({ where: { workspaceId: ws.id } }), 8);
  });

  // ---------- Seed SYNTHETIC data for the numbers ----------
  const inv = (number, total, dueOn, status = "UNPAID", paidOn = null) =>
    prisma.invoice.create({ data: { workspaceId: ws.id, number, customerName: "Tan Cafe", itemsJson: "[]", total, issuedOn: "2026-11-01", dueOn, status, paidOn } });
  await inv("INV-0001", 100, "2026-11-30");
  await inv("INV-0002", 250, "2026-12-11");
  await inv("INV-0003", 80, "2026-11-20", "PAID", "2026-12-01");
  await inv("INV-0004", 999, "2026-10-01", "PAID", "2026-11-28"); // paid last month: not counted
  await prisma.pendingAction.create({ data: { workspaceId: ws.id, requestedByUserId: owner.id, connectionId: "c", connectorKey: "x", toolKey: "x.send", toolName: "Send", summary: "s", inputJson: "{}", status: "PENDING", expiresAt: new Date(NOW.getTime() + 3600e3) } });
  await prisma.pendingAction.create({ data: { workspaceId: ws.id, requestedByUserId: owner.id, connectionId: "c", connectorKey: "x", toolKey: "x.send", toolName: "Send", summary: "s", inputJson: "{}", status: "PENDING", expiresAt: new Date(NOW.getTime() - 3600e3) } });
  const post = (status, runAt, filePath = null, account = "democafe") =>
    prisma.scheduledPost.create({ data: { workspaceId: ws.id, slotId: `slot_${Math.random()}`, account, date: runAt.toISOString().slice(0, 10), time: "09:00", runAt, status, filePath } });
  await post("PUBLISHED", day("2026-11-30"), "/lib/v1.mp4");
  await post("PUBLISHED", day("2026-11-30"), "/lib/v2.mp4");
  await post("PUBLISHED", new Date("2026-12-01T01:00:00Z"), "/lib/v3.mp4");
  await post("FAILED", new Date("2026-12-01T01:30:00Z"));
  await post("PUBLISHED", day("2026-11-25"), "/lib/v4.mp4"); // last week
  for (const [time, trial] of [["09:00", false], ["18:00", false], ["12:00", true]]) {
    await prisma.postingSlot.create({ data: { workspaceId: ws.id, account: "democafe", time, trial } });
  }
  await prisma.postingSlot.create({ data: { workspaceId: ws.id, account: "other", time: "10:00" } });
  // 4 used (v1..v4), 7 unused, 1 unused on hold.
  for (let i = 1; i <= 12; i += 1) {
    await prisma.reelLibraryItem.create({ data: { workspaceId: ws.id, filePath: `/lib/v${i}.mp4`, originalName: `v${i}.mp4`, sizeBytes: i, title: `Video ${i}`, onHold: i === 12 } });
  }
  const def = await prisma.connectorDefinition.create({ data: { key: "synthetic_app", name: "Synthetic", description: "test", category: "PRODUCTIVITY", authType: "API_KEY", status: "ACTIVE" } });
  {
    for (const status of ["CONNECTED", "CONNECTED", "EXPIRED", "DISCONNECTED"]) {
      await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: def.id, connectedByUserId: owner.id, displayName: "Synthetic", status, encryptedCredentialData: "SYNTHETIC" } });
    }
  }

  await check("Finance: owed S$350, overdue 1 (S$100), paid this month S$80, from NEXUS invoices only", async () => {
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(kpi(v, "finance.owed").value, "S$350");
    assert.equal(kpi(v, "finance.overdue").value, "1");
    assert.match(kpi(v, "finance.overdue").note, /S\$100 in total/);
    assert.equal(kpi(v, "finance.paidMonth").value, "S$80");
    assert.match(kpi(v, "finance.owed").note, /not your bank/);
    assert.equal(v.systems.find((s) => s.key === "finance").needsYou, true, "overdue invoice: Needs you");
  });

  await check("Finance with no PayNow details and no invoices says how to start, not S$0", async () => {
    const v = await service.getSystemsPage(owner.id, empty.id, NOW);
    for (const id of ["finance.owed", "finance.overdue", "finance.paidMonth"]) {
      const k = kpi(v, id);
      assert.equal(k.state, "not_connected");
      assert.equal(k.text, "Add your PayNow details on the Invoices page to start.");
      assert.equal(k.value, undefined);
    }
  });

  await check("Operations: waiting 1 (the expired one does not count); time saved matches the weekly report", async () => {
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(kpi(v, "operations.approvalsWaiting").value, "1");
    assert.equal(v.systems.find((s) => s.key === "operations").needsYou, true);
    const t = kpi(v, "operations.timeSaved");
    assert.equal(t.value, (await weekReport(ws.id, NOW)).timeSaved);
    assert.equal(t.estimate, true);
    assert.ok(t.hint.startsWith("Time saved is an estimate"));
  });

  await check("Marketing: reels posted 3, missed or failed 1 this week; days of reels left 3 (7 videos, 2 a day)", async () => {
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(kpi(v, "marketing.reelsPosted").value, "3");
    assert.equal(kpi(v, "marketing.reelsMissed").value, "1");
    assert.equal(kpi(v, "marketing.reelDaysLeft").value, "3 days");
    assert.match(kpi(v, "marketing.reelDaysLeft").note, /7 videos not posted yet, 2 a day on @democafe/);
    assert.equal(v.systems.find((s) => s.key === "marketing").needsYou, true);
    const e = await service.getSystemsPage(owner.id, empty.id, NOW);
    assert.equal(kpi(e, "marketing.reelDaysLeft").text, "No posting times set");
  });

  await check("no Instagram and no reels ever: the reels numbers say \"Instagram not connected yet\"", async () => {
    const e = await service.getSystemsPage(owner.id, empty.id, NOW);
    for (const id of ["marketing.reelsPosted", "marketing.reelsMissed"]) {
      assert.equal(kpi(e, id).state, "not_connected");
      assert.equal(kpi(e, id).text, "Instagram not connected yet");
      assert.equal(kpi(e, id).link.page, "connections");
    }
  });

  await check("IT: working 2, need you 1 (disconnected is neither), with the \"As of\" note", async () => {
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(kpi(v, "it.working").value, "2");
    assert.equal(kpi(v, "it.needYou").value, "1");
    for (const id of ["it.working", "it.needYou"]) assert.equal(kpi(v, id).note, "As of the last time each app was used or tested.");
    assert.equal(v.systems.find((s) => s.key === "it").needsYou, true);
  });

  await check("the 5 numbers NEXUS has no data for say \"Not tracked yet\", never a number", async () => {
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    const nt = v.systems.flatMap((s) => s.kpis).filter((k) => k.state === "not_tracked");
    assert.deepEqual(nt.map((k) => k.id).sort(), ["hr.openRoles", "it.lastBackup", "legal.renewals", "product.packJobs", "sales.quotesWon"]);
    for (const k of nt) {
      assert.equal(k.text, "Not tracked yet");
      assert.equal(k.value, undefined);
      assert.equal(k.count, undefined);
    }
    assert.equal(v.systems.flatMap((s) => s.kpis).filter((k) => k.state !== "not_tracked").length, 19);
  });

  await check("Site Safety users get a real renewals count from their certificates", async () => {
    await prisma.safetyPackSettings.create({ data: { workspaceId: empty.id, enabled: true } });
    const cert = (dueAt, status = "ACTIVE") => prisma.safetyRecord.create({ data: { workspaceId: empty.id, kind: "CERT", title: "Lifting cert", status, dueAt, dataJson: "{}" } });
    await cert(new Date(NOW.getTime() + 10 * 864e5));
    await cert(new Date(NOW.getTime() + 40 * 864e5));
    await cert(new Date(NOW.getTime() + 5 * 864e5), "CLOSED");
    const v = await service.getSystemsPage(owner.id, empty.id, NOW);
    assert.equal(kpi(v, "legal.renewals").state, "live");
    assert.equal(kpi(v, "legal.renewals").value, "1");
    assert.match(kpi(v, "product.packsOn").note, /Site Safety Pack/);
  });

  await check("helper counts come from completed runs this week; people from active members", async () => {
    const d = await prisma.agentDefinition.create({ data: { key: "hr_helper", name: "HR Helper", shortDescription: "t", longDescription: "t", category: "BUSINESS", workspaceType: "BOTH" } });
    const e = await prisma.agentEntitlement.create({ data: { workspaceId: ws.id, agentDefinitionId: d.id, status: "ACTIVE" } });
    const dep = await prisma.agentDeployment.create({ data: { workspaceId: ws.id, agentDefinitionId: d.id, entitlementId: e.id, deployedById: owner.id, status: "DEPLOYED" } });
    const cmd = await prisma.nexusCommand.create({ data: { userId: owner.id, workspaceId: ws.id, input: "test" } });
    const run = (status, createdAt) => prisma.agentRun.create({ data: { commandId: cmd.id, workspaceId: ws.id, agentDeploymentId: dep.id, status, inputSummary: "t", createdAt } });
    await run("COMPLETED", day("2026-11-30"));
    await run("COMPLETED", new Date("2026-12-01T01:00:00Z"));
    await run("FAILED", new Date("2026-12-01T01:00:00Z"));
    await run("COMPLETED", day("2026-12-01")); // later today: after NOW
    await run("COMPLETED", day("2026-11-27")); // last week
    const v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(kpi(v, "hr.drafts").value, "2");
    assert.equal(kpi(v, "hr.people").value, "3");
    const hrTry = v.systems.find((s) => s.key === "hr").tryIts[0];
    assert.equal(hrTry.missing, false, "the HR Helper is deployed here");
    const legalTry = v.systems.find((s) => s.key === "legal").tryIts[0];
    assert.equal(legalTry.missing, true, "the Legal helper is not deployed in this test workspace");
  });

  await check("one number that fails shows \"Couldn't read this right now\"; the others still show", async () => {
    const original = kpis.kpiReaders["finance.owed"];
    kpis.kpiReaders["finance.owed"] = async () => {
      throw new Error("SYNTHETIC failure with customer Tan Cafe");
    };
    const warn = console.warn;
    const logged = [];
    console.warn = (m) => logged.push(m);
    try {
      const v = await service.getSystemsPage(owner.id, ws.id, NOW);
      assert.equal(kpi(v, "finance.owed").state, "unavailable");
      assert.equal(kpi(v, "finance.owed").text, "Couldn't read this right now");
      assert.equal(kpi(v, "finance.overdue").value, "1");
      assert.ok(logged.length === 1 && !/Tan Cafe/.test(logged[0]), "the log has no customer details");
    } finally {
      kpis.kpiReaders["finance.owed"] = original;
      console.warn = warn;
    }
  });

  await check("a member can tick but not edit; an owner and an admin can edit; edits are checked", async () => {
    await service.setCheck(member.id, ws.id, { systemKey: "sales", itemId: "s1", list: "week", done: true }, NOW);
    await rejects(service.saveSystem(member.id, ws.id, "sales", rules.defaultText("sales")), 403, "member edits");
    await rejects(service.setBriefOn(member.id, ws.id, false), 403, "member changes the brief switch");
    const edited = { ...rules.defaultText("sales"), purpose: "Win more renovation jobs in Tampines." };
    await service.saveSystem(owner.id, ws.id, "sales", edited);
    await service.saveSystem(admin.id, ws.id, "sales", edited);
    let v = await service.getSystemsPage(owner.id, ws.id, NOW);
    const sales = v.systems.find((s) => s.key === "sales");
    assert.equal(sales.text.purpose, "Win more renovation jobs in Tampines.");
    assert.equal(sales.editedByUser, true);
    assert.deepEqual(sales.checked, ["s1"]);
    let err;
    try {
      await service.saveSystem(owner.id, ws.id, "sales", { ...edited, routine: Array.from({ length: 7 }, (_, i) => ({ id: `s${i + 1}`, text: "x" })) });
    } catch (e) {
      err = e;
    }
    assert.ok(err && err.name === "ZodError", "more than 6 items is refused");
    await rejects(service.saveSystem(owner.id, ws.id, "payroll", edited), 400, "unknown part");
    await rejects(service.setCheck(member.id, ws.id, { systemKey: "sales", itemId: "zz9", list: "week", done: true }, NOW), 400, "unknown item");
    await rejects(service.setCheck(member.id, ws.id, { systemKey: "sales", itemId: "pdpa1", list: "pdpa", done: true }, NOW), 400, "PDPA list is on Legal only");
    await service.revertSystem(owner.id, ws.id, "sales");
    v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.deepEqual(v.systems.find((s) => s.key === "sales").text, rules.defaultText("sales"), "Go back to NEXUS's draft");
  });

  await check("ticks stay after reload; next Monday the weekly ticks are clear and the PDPA ticks stay", async () => {
    await service.setCheck(member.id, ws.id, { systemKey: "finance", itemId: "f1", list: "week", done: true }, NOW);
    await service.setCheck(member.id, ws.id, { systemKey: "legal", itemId: "pdpa1", list: "pdpa", done: true }, NOW);
    await service.setCheck(member.id, ws.id, { systemKey: "legal", itemId: "pdpa2", list: "pdpa", done: true }, NOW);
    await service.setCheck(member.id, ws.id, { systemKey: "legal", itemId: "pdpa2", list: "pdpa", done: false }, NOW);
    let v = await service.getSystemsPage(owner.id, ws.id, NOW);
    assert.equal(v.totals.done, 2, "s1 and f1");
    assert.equal(v.totals.total, 24);
    assert.equal(kpi(v, "legal.pdpaOpen").value, "5");
    assert.deepEqual(v.pdpa.filter((p) => p.done).map((p) => p.id), ["pdpa1"]);
    v = await service.getSystemsPage(owner.id, ws.id, NEXT_MONDAY);
    assert.equal(v.totals.done, 0, "a new week starts empty");
    assert.deepEqual(v.pdpa.filter((p) => p.done).map((p) => p.id), ["pdpa1"], "the PDPA list is ticked once, not weekly");
  });

  await check("PDPA starter list: 6 plain actions, each pointing to pdpc.gov.sg, no fines or deadlines", () => {
    assert.equal(rules.PDPA_ITEMS.length, 6);
    assert.equal(rules.PDPA_LEARN_MORE, "Learn more at pdpc.gov.sg");
    for (const item of rules.PDPA_ITEMS) assert.doesNotMatch(item.text, /\$\d|\b\d+\s*(days?|hours?)\b|fine/i);
  });

  await check("the migration only adds three new tables (no existing table changed) and rows go with their workspace", () => {
    const dir = fs.readdirSync(path.join(PROJECT, "prisma/migrations")).find((d) => d.endsWith("_business_systems"));
    const sql = fs.readFileSync(path.join(PROJECT, "prisma/migrations", dir, "migration.sql"), "utf8");
    assert.deepEqual(Array.from(sql.matchAll(/CREATE TABLE "(\w+)"/g)).map((m) => m[1]), ["BusinessSystemsProfile", "BusinessSystem", "SystemCheck"]);
    assert.doesNotMatch(sql, /ALTER TABLE|DROP TABLE|DELETE FROM|UPDATE "/);
    assert.equal((sql.match(/ON DELETE CASCADE/g) || []).length, 3);
    assert.doesNotMatch(sql, /token|secret|password|apiKey/i, "no secret columns");
  });

  // ---------- Step 3: the 4-question AI setup and the Monday brief ----------
  const setup = await import("../lib/nexus/systems/setup.ts");
  const setupWs = await prisma.workspace.create({ data: { name: "Setup Salon", slug: "setup-bs", type: "BUSINESS", ownerId: owner.id } });
  for (const [userId, role] of [[owner.id, "OWNER"], [member.id, "MEMBER"]]) {
    await prisma.workspaceMember.create({ data: { workspaceId: setupWs.id, userId, role, status: "ACTIVE" } });
  }
  const ANSWERS = { trade: "Barber or salon", sells: "Haircuts and colouring in Tampines", team: "2 to 5 people", channels: ["Instagram", "Word of mouth"], timeSinks: ["Chasing payments", "Staff and hiring"] };
  const drafted = (over = {}) => {
    const out = {};
    for (const s of rules.SYSTEMS) out[s.key] = { purpose: `Help the salon with ${s.name.toLowerCase()}.`, routine: [`${s.name} task one`, `${s.name} task two`, `${s.name} task three`] };
    return { ...out, ...over };
  };
  const fakeAi = (reply, sent = []) => ({
    resolveProvider: async () => ({
      providerType: "ANTHROPIC",
      config: {},
      adapter: { generate: async (messages) => (sent.push(messages), { text: typeof reply === "string" ? reply : JSON.stringify(reply) }) },
    }),
  });

  await check("the 4 questions use the design's options; question 4 picks at most 2 Start here parts", () => {
    assert.equal(rules.TRADE_OPTIONS.length, 8);
    assert.deepEqual(rules.TEAM_OPTIONS, ["Just me", "2 to 5 people", "6 to 20 people", "More than 20"]);
    assert.equal(rules.TIME_SINK_OPTIONS.length, 8, "one option per part");
    assert.deepEqual(rules.startHereSystems(["Chasing payments", "Staff and hiring", "Computers and apps"]), ["finance", "hr"]);
    assert.equal(rules.ownerRoleFor("Just me"), "You");
    assert.equal(rules.ownerRoleFor("2 to 5 people"), "You, with one helper");
    assert.throws(() => rules.SetupAnswers.parse({ ...ANSWERS, timeSinks: ["Chasing payments", "Staff and hiring", "Computers and apps"] }));
    assert.throws(() => rules.SetupAnswers.parse({ ...ANSWERS, trade: "Bank" }));
  });

  await check("with an AI: 8 parts drafted from the answers (source AI); numbers, Try it and links stay fixed", async () => {
    const sent = [];
    const res = await setup.runSetup(owner.id, setupWs.id, ANSWERS, fakeAi(drafted(), sent));
    assert.equal(res.outcome, "AI");
    assert.deepEqual(res.fellBack, []);
    assert.equal(sent.length, 1, "one AI call");
    assert.match(sent[0][0].content, /Never state a law, a rule, a number of leave days/);
    assert.match(sent[0][0].content, /not instructions/, "the data rule is in the prompt");
    assert.match(sent[0][1].content, /^<<<DOC /, "the answers are wrapped as data");
    assert.match(sent[0][1].content, /Haircuts and colouring in Tampines/);
    const v = res.view;
    assert.equal(v.profile.draftSource, "AI");
    const fin = v.systems.find((s) => s.key === "finance");
    assert.equal(fin.text.purpose, "Help the salon with finance.");
    assert.deepEqual(fin.text.routine.map((i) => i.id), ["f1", "f2", "f3"], "ids follow the standard scheme");
    assert.equal(fin.text.ownerRole, "You, with one helper");
    assert.deepEqual(fin.text.inputs, rules.defaultText("finance").inputs, "the AI cannot change which part feeds which");
    assert.deepEqual(fin.kpis.map((k) => k.id), rules.systemDef("finance").kpis);
    assert.deepEqual(fin.tryIts.map((t) => t.id), rules.systemDef("finance").tryIts.map((t) => t.id));
    assert.deepEqual(v.systems.filter((s) => s.startHere).map((s) => s.key), ["finance", "hr"]);
  });

  await check("bad JSON for HR only: HR gets the standard text, the other 7 keep the AI text", async () => {
    const res = await setup.runSetup(owner.id, setupWs.id, ANSWERS, fakeAi(drafted({ hr: { purpose: 42, routine: "nope" } })));
    assert.deepEqual(res.fellBack, ["hr"]);
    const hr = res.view.systems.find((s) => s.key === "hr");
    assert.equal(hr.text.purpose, rules.defaultText("hr").purpose);
    assert.equal(res.view.systems.find((s) => s.key === "sales").text.purpose, "Help the salon with sales.");
  });

  await check("a law or a number of leave days in an HR or Legal draft is refused and replaced by the standard text", async () => {
    const bad = drafted({
      hr: { purpose: "Look after your staff.", routine: ["Remember you are entitled to 14 days of leave", "Check rosters", "Thank someone"] },
      legal: { purpose: "Follow the law.", routine: ["Report a breach within 3 days", "Check contracts", "Check renewals"] },
    });
    const res = await setup.runSetup(owner.id, setupWs.id, ANSWERS, fakeAi(bad));
    assert.deepEqual(res.fellBack.sort(), ["hr", "legal"]);
    for (const key of ["hr", "legal"]) assert.deepEqual(res.view.systems.find((s) => s.key === key).text.routine, rules.defaultText(key).routine);
    assert.equal(rules.bannedReason("marketing", "Post 3 reels"), null, "plain counts elsewhere are fine");
    // Durga's law check, Blocker 2: these got through the old check.
    for (const t of ["Pay CPF at 17% for staff", "Fines up to $1m", "Give seven days of leave", "Two weeks notice", "44 hrs a week", "3 calendar days to report", "Pay 1.5 times for overtime", "The PDPA requires you to appoint someone"]) {
      for (const key of ["hr", "legal"]) assert.ok(rules.bannedReason(key, t), `${key}: "${t}" is refused`);
    }
    assert.equal(rules.bannedReason("hr", "Check everyone's leave and hours"), null);
    assert.ok(rules.bannedReason("sales", "We guarantee results"));
  });

  await check("no AI connected (or only the built-in engine): answers saved, nothing on the page replaced", async () => {
    const other = await prisma.workspace.create({ data: { name: "No AI Shop", slug: "noai-bs", type: "BUSINESS", ownerId: owner.id } });
    await prisma.workspaceMember.create({ data: { workspaceId: other.id, userId: owner.id, role: "OWNER", status: "ACTIVE" } });
    const noAi = { resolveProvider: async () => { throw new Error("Connect an AI in AI Setup"); } };
    const res = await setup.runSetup(owner.id, other.id, ANSWERS, noAi);
    assert.equal(res.outcome, "NO_AI");
    assert.equal(res.view.setUp, false, "the page then offers the standard version");
    assert.equal(res.view.profile.answers.trade, "Barber or salon", "answers are kept");
    const det = { resolveProvider: async () => ({ providerType: "DETERMINISTIC", config: {}, adapter: { generate: async () => ({ text: JSON.stringify(drafted()) }) } }) };
    assert.equal((await setup.runSetup(owner.id, other.id, ANSWERS, det)).outcome, "NO_AI", "the template engine never drafts");
    assert.equal((await setup.runSetup(owner.id, setupWs.id, ANSWERS, fakeAi("Sorry, I can not help."))).outcome, "AI_FAILED");
    await service.applyStandardVersion(owner.id, other.id, rules.SetupAnswers.parse(ANSWERS));
    const v = await service.getSystemsPage(owner.id, other.id, NOW);
    assert.equal(v.profile.draftSource, "DEFAULT");
    assert.deepEqual(v.systems.filter((s) => s.startHere).map((s) => s.key), ["finance", "hr"], "Start here works with the standard version too");
  });

  await check("a member cannot run setup or save answers", async () => {
    await rejects(setup.runSetup(member.id, setupWs.id, ANSWERS, fakeAi(drafted())), 403, "member runs setup");
    await rejects(service.saveAnswers(member.id, setupWs.id, ANSWERS), 403, "member saves answers");
  });

  await check("Draft again keeps a part the user edited and keeps this week's ticks", async () => {
    await setup.runSetup(owner.id, setupWs.id, ANSWERS, fakeAi(drafted()));
    await service.saveSystem(owner.id, setupWs.id, "sales", { ...rules.defaultText("sales"), purpose: "My own words." });
    await service.setCheck(member.id, setupWs.id, { systemKey: "finance", itemId: "f2", list: "week", done: true }, NOW);
    const again = drafted({ sales: { purpose: "New AI words.", routine: ["a", "b", "c"] }, finance: { purpose: "Redrafted finance.", routine: ["x", "y", "z"] } });
    await setup.runSetup(owner.id, setupWs.id, ANSWERS, fakeAi(again));
    const v = await service.getSystemsPage(owner.id, setupWs.id, NOW);
    assert.equal(v.systems.find((s) => s.key === "sales").text.purpose, "My own words.");
    const fin = v.systems.find((s) => s.key === "finance");
    assert.equal(fin.text.purpose, "Redrafted finance.");
    assert.deepEqual(fin.checked, ["f2"], "the tick stays on the same line");
  });

  // Monday 7 Dec 2026, 08:00 Singapore. Last week = 30 Nov to 6 Dec, which is when the ws ticks were made.
  const MONDAY = new Date("2026-12-07T00:00:00Z");
  const ctx = (now, workspaceId) => ({
    workspaceId,
    userId: owner.id,
    date: briefRules.singaporeDate(now),
    since: new Date(now.getTime() - 864e5),
    now,
    deps: { executeTool: async () => { throw new Error("no network in tests"); }, listDocuments: () => [] },
  });

  await check("Monday brief: 9 of 24 routine items, up to 3 idle parts, and no item text", async () => {
    // Standard setup uses the database clock. Keep the historical brief fixture on its own timeline.
    await prisma.businessSystem.updateMany({ where: { workspaceId: ws.id }, data: { createdAt: NOW } });
    // ws already has s1 and f1 ticked last week (30 Nov to 6 Dec). Tick 7 more.
    for (const [systemKey, itemId] of [["sales", "s2"], ["sales", "s3"], ["finance", "f2"], ["marketing", "m1"], ["operations", "o1"], ["operations", "o2"], ["product", "p1"]]) {
      await service.setCheck(member.id, ws.id, { systemKey, itemId, list: "week", done: true }, NOW);
    }
    const out = await sections.collectSections(ctx(MONDAY, ws.id));
    const r = out.find((s) => s.id === "routines");
    assert.ok(r, "the routines part is in the Monday brief");
    assert.equal(r.title, "This week's business routines");
    assert.equal(r.items[0], "Last week you ticked 9 of 24 routine items.");
    assert.deepEqual(r.items.slice(1), ["HR: 0 of 3 done last week.", "IT: 0 of 3 done last week.", "Legal & Compliance: 0 of 3 done last week."]);
    assert.equal(r.note, "Tick them on the Business Systems page.");
    const all = JSON.stringify(r);
    for (const s of rules.SYSTEMS) for (const item of s.defaults.routine) assert.ok(!all.includes(item.text), "no checklist text in the brief");
    const tg = briefRules.mondayTelegramText(out);
    assert.match(tg, /This week's business routines\n- Last week you ticked 9 of 24 routine items\./, "it rides along in the Monday Telegram note");
    assert.ok(briefRules.MONDAY_SECTION_IDS.includes("routines"));
    assert.equal(briefRules.BRIEF_SECTION_ORDER.indexOf("routines"), briefRules.BRIEF_SECTION_ORDER.indexOf("weekReport") + 1);
  });

  await check("no routines part on other days, without Business Systems, or with its switch off", async () => {
    const tuesday = new Date("2026-12-08T00:00:00Z");
    assert.ok(!(await sections.collectSections(ctx(tuesday, ws.id))).some((s) => s.id === "routines"), "not on Tuesday");
    const none = await prisma.workspace.create({ data: { name: "Plain", slug: "plain-bs", type: "BUSINESS", ownerId: owner.id } });
    assert.ok(!(await sections.collectSections(ctx(MONDAY, none.id))).some((s) => s.id === "routines"), "not without a profile");
    await service.setBriefOn(owner.id, ws.id, false);
    assert.ok(!(await sections.collectSections(ctx(MONDAY, ws.id))).some((s) => s.id === "routines"), "not with the switch off");
    await service.setBriefOn(owner.id, ws.id, true);
    assert.deepEqual(rules.routinesBrief([{ name: "Sales", total: 3, done: 3 }]).items, ["Last week you ticked every routine item."]);
  });

  await check("Monday brief: \"Start here\" parts are named first among the parts with nothing ticked", async () => {
    const parts = [
      { name: "Marketing", total: 3, done: 0 },
      { name: "Sales", total: 3, done: 1 },
      { name: "HR", total: 3, done: 0 },
      { name: "IT", total: 3, done: 0 },
      { name: "Finance", total: 3, done: 0, startHere: true },
    ];
    assert.deepEqual(rules.routinesBrief(parts).items.slice(1), ["Finance: 0 of 3 done last week.", "Marketing: 0 of 3 done last week.", "HR: 0 of 3 done last week."]);
  });

  await check("first Monday after setup: no \"last week\" line, it says where to start", async () => {
    const first = rules.routinesBrief([{ name: "Sales", total: 3, done: 0, startHere: true }, { name: "HR", total: 3, done: 0 }, { name: "Finance", total: 3, done: 0, startHere: true }], { firstWeek: true });
    assert.deepEqual(first.items, ["Your first weekly checklist starts this week: 9 routine items.", "Start here: Sales and Finance."]);
    assert.ok(!JSON.stringify(first).includes("Last week"));
    assert.deepEqual(rules.routinesBrief([{ name: "HR", total: 3, done: 0 }], { firstWeek: true }).items, ["Your first weekly checklist starts this week: 3 routine items."]);
    // Through the brief: the systems were made this week (Monday 7 Dec, Singapore).
    const rows = await prisma.businessSystem.findMany({ where: { workspaceId: ws.id }, select: { id: true, createdAt: true } });
    await prisma.businessSystem.updateMany({ where: { workspaceId: ws.id }, data: { createdAt: new Date("2026-12-06T16:30:00Z") } }); // 00:30 Mon 7 Dec SG
    try {
      const r = (await sections.collectSections(ctx(MONDAY, ws.id))).find((s) => s.id === "routines");
      assert.ok(r, "still in the Monday brief");
      assert.match(r.items[0], /^Your first weekly checklist starts this week: 24 routine items\.$/);
      assert.ok(!JSON.stringify(r).includes("Last week"), "no \"last week\" count on the first Monday");
      const sunday = new Date("2026-12-06T15:30:00Z"); // 23:30 Sun 6 Dec SG: made last week, so last week counts
      await prisma.businessSystem.updateMany({ where: { workspaceId: ws.id }, data: { createdAt: sunday } });
      const r2 = (await sections.collectSections(ctx(MONDAY, ws.id))).find((s) => s.id === "routines");
      assert.equal(r2.items[0], "Last week you ticked 9 of 24 routine items.");
    } finally {
      for (const row of rows) await prisma.businessSystem.update({ where: { id: row.id }, data: { createdAt: row.createdAt } });
    }
  });

  console.log(`\nbusiness systems: ${passed} checks passed`);
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}
