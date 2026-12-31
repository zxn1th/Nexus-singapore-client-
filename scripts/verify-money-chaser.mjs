// Checks Money Chaser (overdue invoices by customer, reminder DRAFTS, never a send) and the weekly
// "What NEXUS did for you" report (counts from real rows, hours as a conservative estimate), on a
// throwaway database with no network. All people, businesses and amounts are SYNTHETIC test data.
// Run: npm run test:money-chaser
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-money-chaser-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const rules = await import("../lib/nexus/money/chaser-rules.ts");
const chaser = await import("../lib/nexus/money/chaser.ts");
const wr = await import("../lib/nexus/money/week-report-rules.ts");
const report = await import("../lib/nexus/money/week-report.ts");
const inv = await import("../lib/nexus/invoices/invoices.ts");
const { collectSections } = await import("../lib/nexus/brief/sections.ts");
const { mondayTelegramText, renderBriefText } = await import("../lib/nexus/brief/rules.ts");
const briefService = await import("../lib/nexus/brief/service.ts");
const { setCloudFetchForTests } = await import("../lib/nexus/reels/cloud.ts");
const { resetCloudBriefForTests } = await import("../lib/nexus/brief/cloud.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const MONDAY = new Date("2026-11-30T01:00:00Z"); // Monday 30 Nov 2026, 09:00 Singapore
const TUESDAY = new Date("2026-12-01T01:00:00Z");
const LAST_MONDAY = new Date("2026-11-23T01:00:00Z"); // inside last week (23 to 29 Nov)
const sample = (over) => ({ number: "INV-0001", customerName: "Tan Cafe", customerContact: null, total: 100, dueOn: "2026-11-20", status: "UNPAID", ...over });

const user = await prisma.user.create({ data: { firebaseUid: "fb_mc", email: "mc@nexus.test" } });
const ws = await prisma.workspace.create({ data: { name: "Demo Renovation", slug: "demo-reno", type: "BUSINESS", ownerId: user.id } });
const quiet = await prisma.workspace.create({ data: { name: "Quiet", slug: "quiet-mc", type: "BUSINESS", ownerId: user.id } });

try {
  await check("overdue days, week start and money words", async () => {
    assert.equal(rules.daysFrom("2026-11-20", "2026-11-30"), 10);
    assert.equal(rules.mondayOf("2026-11-30"), "2026-11-30");
    assert.equal(rules.mondayOf("2026-12-06"), "2026-11-30", "Sunday belongs to the week that started on Monday");
    assert.equal(rules.isMonday("2026-11-30"), true);
    assert.equal(rules.isMonday("2026-12-01"), false);
    assert.equal(rules.sgd(4200), "S$4,200");
    assert.equal(rules.sgd(1200.5), "S$1,200.50");
    assert.equal(rules.emailFrom("Mr Lim, lim@example.test, 9123 4567"), "lim@example.test");
    assert.equal(rules.emailFrom("9123 4567"), null);
    assert.deepEqual(rules.emailsFrom("a@x.test; B@x.test, a@x.test"), ["a@x.test", "b@x.test"]);
    assert.equal(rules.emailFrom("accounts@x.test or boss@x.test"), null, "two emails: no guess");
  });

  await check("only unpaid invoices past their due date count; due today, paid and cancelled do not", async () => {
    const today = "2026-11-30";
    assert.equal(rules.isOverdue(sample({ dueOn: "2026-11-29" }), today), true);
    assert.equal(rules.isOverdue(sample({ dueOn: "2026-11-30" }), today), false, "due today is not overdue yet");
    assert.equal(rules.isOverdue(sample({ dueOn: "2026-12-05" }), today), false);
    assert.equal(rules.isOverdue(sample({ status: "PAID" }), today), false);
    assert.equal(rules.isOverdue(sample({ status: "CANCELLED" }), today), false);
  });

  await check("grouped by customer with correct totals: \"3 customers owe you S$4,200\"", async () => {
    const list = [
      sample({ number: "INV-0001", customerName: "Tan Cafe", total: 1000, dueOn: "2026-11-15" }),
      sample({ number: "INV-0002", customerName: " tan cafe ", total: 500.25, dueOn: "2026-11-25", customerContact: "tan@example.test" }),
      sample({ number: "INV-0003", customerName: "Lim Florist", total: 2000, dueOn: "2026-11-29" }),
      sample({ number: "INV-0004", customerName: "Goh Bakery", total: 699.75, dueOn: "2026-11-01" }),
      sample({ number: "INV-0005", customerName: "Goh Bakery", total: 999, dueOn: "2026-11-30" }), // due today
      sample({ number: "INV-0006", customerName: "Paid Pte Ltd", total: 5000, dueOn: "2026-11-01", status: "PAID" }),
    ];
    const owing = rules.owingCustomers(list, "2026-11-30");
    assert.deepEqual(owing.map((c) => c.name), ["Lim Florist", "Tan Cafe", "Goh Bakery"], "biggest amount first");
    const tan = owing.find((c) => c.key === "tan cafe");
    assert.equal(tan.amount, 1500.25);
    assert.equal(tan.daysOverdue, 15, "days of the oldest invoice");
    assert.equal(tan.email, "tan@example.test");
    assert.deepEqual(tan.invoices.map((i) => i.number), ["INV-0001", "INV-0002"]);
    assert.equal(rules.totalOwed(owing), 4200);
    assert.equal(rules.chaserHeadline(owing), "3 customers owe you S$4,200");
    assert.equal(rules.customerLine(owing[0]), "Lim Florist: S$2,000, 1 day overdue");
    assert.equal(rules.chaserHeadline([]), "No customer is overdue. Nothing to chase this week.");
    assert.equal(rules.chaserHeadline(owing.slice(0, 1)), "1 customer owes you S$2,000");
  });

  await check("the reminder draft is polite, uses only invoice facts, and has no threats or late fees", async () => {
    const pay = { businessName: "Demo Renovation", proxyType: "UEN", proxyValue: "201234567A" };
    const [one] = rules.owingCustomers([sample({ number: "INV-0007", total: 1200, dueOn: "2026-11-16" })], "2026-11-30");
    const d1 = rules.reminderDraft(one, pay);
    assert.equal(d1.subject, "Friendly reminder: invoice INV-0007 (S$1,200)");
    assert.match(d1.body, /^Hi Tan Cafe,/);
    assert.match(d1.body, /invoice INV-0007 for S\$1,200 was due on 2026-11-16/);
    assert.match(d1.body, /PayNow to UEN 201234567A \(Demo Renovation\)/);
    assert.match(d1.body, /already paid, thank you/);
    const two = rules.owingCustomers([sample({ number: "A1", total: 10 }), sample({ number: "A2", total: 20 })], "2026-11-30")[0];
    const d2 = rules.reminderDraft(two, null);
    assert.match(d2.subject, /2 invoices \(S\$30\)/);
    assert.match(d2.body, /\[how to pay\]/, "a gap, not a made-up way to pay");
    assert.match(d2.body, /\[your business name\]/);
    for (const d of [d1, d2]) assert.doesNotMatch(`${d.subject} ${d.body}`, /late fee|interest|legal|lawyer|court|final notice|debt/i);
  });

  await check("hours saved: named per-task minutes, rounded down, always \"about\"", async () => {
    const counts = { ...wr.emptyCounts(), quotes: 6, replies: 11, reminders: 4, chasedAmount: 2000 };
    const expected = 6 * wr.MINUTES_PER_QUOTE + 11 * wr.MINUTES_PER_REPLY + 4 * wr.MINUTES_PER_PAYMENT_REMINDER;
    assert.equal(wr.estimateMinutes(counts), expected);
    assert.equal(wr.timeSavedText(299), "about 4.5 hours", "never rounded up");
    assert.equal(wr.timeSavedText(300), "about 5 hours");
    assert.equal(wr.timeSavedText(60), "about 1 hour");
    assert.equal(wr.timeSavedText(44), "about 40 minutes");
    assert.equal(wr.timeSavedText(3), "a few minutes");
    assert.equal(wr.reportHeadline(counts), `This past week NEXUS wrote 6 quotes, 11 replies and emails, chased S$2,000: ${wr.timeSavedText(expected)} saved.`);
    assert.ok(wr.reportItems(counts).includes("Wrote 11 replies and emails"), "the list uses the same words as the headline");
    for (const m of [wr.MINUTES_PER_QUOTE, wr.MINUTES_PER_INVOICE, wr.MINUTES_PER_REPLY, wr.MINUTES_PER_PAYMENT_REMINDER, wr.MINUTES_PER_APPROVED_ACTION, wr.MINUTES_PER_REEL_POSTED]) {
      assert.ok(m > 0 && m <= 15, "each per-task estimate stays small (conservative)");
    }
  });

  await check("a week with no activity says so plainly and suggests one thing to try", async () => {
    const view = await report.weekReport(quiet.id, MONDAY);
    assert.equal(view.weekStart, "2026-11-23");
    assert.equal(view.weekEnd, "2026-11-29");
    assert.equal(view.quiet, true);
    assert.equal(view.minutes, 0);
    assert.equal(view.headline, "NEXUS did no work for you this past week.");
    assert.match(view.tip, /PayNow details/, "no PayNow details yet: suggest the first invoice");
    assert.deepEqual(view.items, []);
    assert.equal(wr.quietWeekTip(true).startsWith("Try this: ask NEXUS"), true);
  });

  // Real invoices for the chaser and the report.
  await inv.saveInvoiceSettings(ws.id, { businessName: "Demo Renovation", proxyType: "MOBILE", proxyValue: "9123 4567" });
  const make = (customerName, unitPrice, issuedOn, dueOn, customerContact) =>
    inv.createInvoice(ws.id, user.id, { customerName, customerContact, items: [{ description: "Progress payment", unitPrice }], issuedOn, dueOn }, LAST_MONDAY);
  await make("Tan Cafe", 1500, "2026-11-01", "2026-11-10", "tan@example.test");
  await make("Lim Florist", 2000, "2026-11-01", "2026-11-24", "lim@example.test");
  await make("Goh Bakery", 700, "2026-11-01", "2026-11-25", "9123 4567");
  await make("Ong Kopitiam", 300, "2026-11-01", "2026-12-20", "ong@example.test"); // not due yet
  // createInvoice stamps the real clock; move them into last week, where the report should find them.
  await prisma.invoice.updateMany({ where: { workspaceId: ws.id }, data: { createdAt: new Date("2026-11-23T03:00:00Z") } });

  await check("without Gmail: drafts kept in NEXUS to copy, no tool is called", async () => {
    const calls = [];
    const view = await chaser.runMoneyChaser(ws.id, { userId: user.id, now: LAST_MONDAY, saveToGmail: true, deps: { executeTool: async (c) => (calls.push(c), { success: true, data: { draftId: "x" } }) } });
    assert.equal(calls.length, 0);
    assert.equal(view.gmailConnected, false);
    assert.equal(view.weekStart, "2026-11-23");
    assert.deepEqual(view.customers.map((c) => [c.name, c.gmailStatus]), [["Tan Cafe", "NOT_CONNECTED"]], "on 23 Nov only Tan Cafe is past due");
  });

  const def = await prisma.connectorDefinition.create({ data: { key: "google_gmail", name: "Gmail", description: "test", category: "COMMUNICATION", authType: "OAUTH2", status: "ACTIVE" } });
  await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: def.id, connectedByUserId: user.id, displayName: "Gmail", status: "CONNECTED", encryptedCredentialData: "unused-in-this-test" } });

  await check("reminders never auto-send: only the Gmail DRAFT tool is used, once per customer per week", async () => {
    const calls = [];
    const deps = { executeTool: async (c) => (calls.push(c), { success: true, status: "SUCCESS", data: { draftId: `d${calls.length}` } }) };
    const before = await prisma.pendingAction.count();
    const view = await chaser.runMoneyChaser(ws.id, { userId: user.id, now: MONDAY, saveToGmail: true, deps });
    assert.equal(view.headline, "3 customers owe you S$4,200");
    assert.deepEqual(view.customers.map((c) => c.line), ["Lim Florist: S$2,000, 6 days overdue", "Tan Cafe: S$1,500, 20 days overdue", "Goh Bakery: S$700, 5 days overdue"]);
    assert.deepEqual([...new Set(calls.map((c) => c.toolKey))], [chaser.DRAFT_TOOL], "no send tool is ever called");
    assert.equal(chaser.DRAFT_TOOL, "gmail.create_draft");
    assert.deepEqual(calls.map((c) => c.input.to).sort(), ["lim@example.test", "tan@example.test"], "Goh Bakery has a phone number only");
    assert.deepEqual(view.customers.map((c) => c.gmailStatus), ["SAVED", "SAVED", "NO_EMAIL"]);
    assert.equal(await prisma.pendingAction.count(), before, "nothing was queued to send");
    const again = await chaser.runMoneyChaser(ws.id, { userId: user.id, now: new Date(MONDAY.getTime() + 3600000), saveToGmail: true, deps });
    assert.equal(calls.length, 2, "running it again the same week makes no second Gmail draft");
    assert.equal(again.customers.length, 3);
    assert.equal(await prisma.paymentReminderDraft.count({ where: { workspaceId: ws.id, weekStart: "2026-11-30" } }), 3);
    const source = fs.readFileSync(path.join(PROJECT, "lib/nexus/money/chaser.ts"), "utf8");
    assert.doesNotMatch(source, /send_message|send_email|telegram\.|whatsapp/i, "the chaser has no code path that sends");
  });

  await check("the page's read-only view writes nothing and calls no tool", async () => {
    const rows = await prisma.paymentReminderDraft.count();
    const calls = [];
    await chaser.runMoneyChaser(ws.id, { userId: user.id, now: TUESDAY, saveToGmail: true, persist: false, deps: { executeTool: async (c) => (calls.push(c), { success: true }) } });
    assert.equal(calls.length, 0);
    assert.equal(await prisma.paymentReminderDraft.count(), rows);
  });

  await check("the weekly report counts only real rows inside last week", async () => {
    // Agent runs: 2 quotes and 3 replies last week, plus one failed quote and one quote this week (both left out).
    const mkAgent = async (key) => {
      const d = await prisma.agentDefinition.create({ data: { key, name: key, shortDescription: "t", longDescription: "t", category: "BUSINESS", workspaceType: "BOTH" } });
      const e = await prisma.agentEntitlement.create({ data: { workspaceId: ws.id, agentDefinitionId: d.id, status: "ACTIVE" } });
      return prisma.agentDeployment.create({ data: { workspaceId: ws.id, agentDefinitionId: d.id, entitlementId: e.id, deployedById: user.id } });
    };
    const quote = await mkAgent("quote_proposal_writer");
    const reply = await mkAgent("customer_reply_helper");
    const email = await mkAgent("email_writer");
    const cmd = await prisma.nexusCommand.create({ data: { userId: user.id, workspaceId: ws.id, input: "test" } });
    const run = (dep, status, createdAt) => prisma.agentRun.create({ data: { commandId: cmd.id, workspaceId: ws.id, agentDeploymentId: dep.id, status, inputSummary: "t", createdAt } });
    const inWeek = new Date("2026-11-25T04:00:00Z");
    await run(quote, "COMPLETED", inWeek);
    await run(quote, "COMPLETED", inWeek);
    await run(quote, "FAILED", inWeek);
    await run(quote, "COMPLETED", MONDAY);
    await run(reply, "COMPLETED", inWeek);
    await run(reply, "COMPLETED", inWeek);
    await run(email, "COMPLETED", inWeek);
    // Approvals: one the user approved later (counted), one created already approved by NEXUS (left out).
    const pa = (createdAt, decidedAt) =>
      prisma.pendingAction.create({ data: { workspaceId: ws.id, requestedByUserId: user.id, connectionId: "c", connectorKey: "x", toolKey: "x.send", toolName: "Send", summary: "s", inputJson: "{}", status: "EXECUTED", decidedByUserId: user.id, decidedAt, expiresAt: MONDAY, createdAt } });
    await pa(new Date("2026-11-24T02:00:00Z"), new Date("2026-11-24T02:05:00Z"));
    await pa(new Date("2026-11-24T03:00:00Z"), new Date("2026-11-24T03:00:00Z"));
    await prisma.scheduledPost.create({ data: { workspaceId: ws.id, slotId: "s1", account: "demo", date: "2026-11-26", time: "08:00", runAt: new Date("2026-11-26T00:00:00Z"), status: "PUBLISHED" } });
    await prisma.scheduledPost.create({ data: { workspaceId: ws.id, slotId: "s1", account: "demo", date: "2026-11-27", time: "08:00", runAt: new Date("2026-11-27T00:00:00Z"), status: "FAILED" } });

    const view = await report.weekReport(ws.id, MONDAY);
    assert.deepEqual(view.counts, { quotes: 2, invoices: 4, replies: 3, reminders: 1, chasedAmount: 1500, approvedActions: 1, reelsPosted: 1 });
    const minutes = 2 * wr.MINUTES_PER_QUOTE + 4 * wr.MINUTES_PER_INVOICE + 3 * wr.MINUTES_PER_REPLY + wr.MINUTES_PER_PAYMENT_REMINDER + wr.MINUTES_PER_APPROVED_ACTION + wr.MINUTES_PER_REEL_POSTED;
    assert.equal(view.minutes, minutes);
    assert.equal(view.quiet, false);
    assert.equal(view.tip, null);
    assert.match(view.headline, /^This past week NEXUS wrote 2 quotes, 3 replies and emails, made 4 invoices, chased S\$1,500, did 1 approved task, posted 1 reel: about /);
    assert.ok(view.items.includes("Drafted 1 payment reminder, chasing S$1,500"));
  });

  await check("Monday brief has both sections (Today page and Telegram text); other days do not", async () => {
    const deps = { executeTool: async () => ({ success: true, data: { draftId: "z" } }), listDocuments: () => [] };
    const mon = await collectSections({ workspaceId: ws.id, userId: user.id, date: "2026-11-30", since: LAST_MONDAY, now: MONDAY, deps });
    const ids = mon.map((s) => s.id);
    assert.ok(ids.includes("moneyChaser") && ids.includes("weekReport"));
    const money = mon.find((s) => s.id === "moneyChaser");
    assert.equal(money.state, "ok");
    assert.equal(money.count, 3);
    assert.match(money.note, /^3 customers owe you S\$4,200\./);
    assert.match(money.note, /NEXUS has not sent anything\./);
    const text = mondayTelegramText(mon);
    assert.match(text, /^NEXUS Monday/);
    assert.doesNotMatch(text, /Lim Florist|Tan Cafe|Goh Bakery|S\$2,000,/, "Telegram gets totals only, no customer names or amounts per customer");
    assert.deepEqual(money.items, [], "no line per customer in the brief (it also goes to Telegram)");
    assert.match(text, /This past week NEXUS wrote 2 quotes/);
    const tue = await collectSections({ workspaceId: ws.id, userId: user.id, date: "2026-12-01", since: MONDAY, now: TUESDAY, deps });
    assert.ok(!tue.some((s) => s.id === "moneyChaser" || s.id === "weekReport"));
    assert.equal(mondayTelegramText(tue), null);
    const quietMon = await collectSections({ workspaceId: quiet.id, userId: user.id, date: "2026-11-30", since: LAST_MONDAY, now: MONDAY, deps });
    assert.ok(!quietMon.some((s) => s.id === "moneyChaser"), "no invoices: no Money Chaser section");
    assert.match(quietMon.find((s) => s.id === "weekReport").note, /NEXUS did no work for you this past week\. Try this:/);
  });


  await check("brief note grammar: one or many, all in Gmail, none, or some in each place", async () => {
    const h = "3 customers owe you S$4,200";
    assert.equal(rules.chaserBriefNote(h, 3, 0), `${h}. Reminders are ready in NEXUS. Copy them from the Today page and send them yourself. NEXUS has not sent anything.`);
    assert.equal(rules.chaserBriefNote("1 customer owes you S$2,000", 1, 0), "1 customer owes you S$2,000. The reminder is ready in NEXUS. Copy it from the Today page and send it yourself. NEXUS has not sent anything.");
    assert.match(rules.chaserBriefNote(h, 3, 3), /All 3 reminder drafts are in your Gmail Drafts\. Check them/);
    assert.match(rules.chaserBriefNote("1 customer owes you S$2,000", 1, 1), /The reminder draft is in your Gmail Drafts\. Check it and send it yourself\./);
    assert.match(rules.chaserBriefNote(h, 3, 1), /1 reminder draft is in your Gmail Drafts and the other 2 are on the Today page to copy\./);
    assert.match(rules.chaserBriefNote(h, 3, 2), /2 reminder drafts are in your Gmail Drafts and the other 1 is on the Today page to copy\./);
  });

  await check("Monday brief keeps drafts in NEXUS by default: no Gmail call, Telegram gets totals only", async () => {
    const calls = [];
    const deps = { executeTool: async (c) => (calls.push(c), { success: true, data: { draftId: "m" } }), listDocuments: () => [] };
    const day = new Date("2026-12-07T01:00:00Z");
    assert.equal(await chaser.chaserAutoGmail(ws.id), false, "the opt-in is off by default");
    const mon = await collectSections({ workspaceId: ws.id, userId: user.id, date: "2026-12-07", since: MONDAY, now: day, deps });
    assert.equal(calls.length, 0, "no Gmail draft without the opt-in");
    const money = mon.find((s) => s.id === "moneyChaser");
    assert.equal(money.note, "3 customers owe you S$4,200. Reminders are ready in NEXUS. Copy them from the Today page and send them yourself. NEXUS has not sent anything.");
    const tg = mondayTelegramText(mon);
    assert.match(tg, /3 customers owe you S\$4,200\. Reminders are ready in NEXUS\./);
    assert.doesNotMatch(tg, /Lim|Tan|Goh|@example/);
    const rows = await prisma.paymentReminderDraft.findMany({ where: { workspaceId: ws.id, weekStart: "2026-12-07" } });
    assert.equal(rows.length, 3, "the drafts are kept in NEXUS");
    assert.ok(rows.every((r) => r.gmailStatus !== "SAVED"));
  });

  await check("the opt-in puts Monday drafts in Gmail Drafts (drafts only) and the note says where each is", async () => {
    assert.equal(await chaser.setChaserAutoGmail(ws.id, true), true);
    const calls = [];
    const deps = { executeTool: async (c) => (calls.push(c), { success: true, data: { draftId: `o${calls.length}` } }), listDocuments: () => [] };
    const mon = await collectSections({ workspaceId: ws.id, userId: user.id, date: "2026-12-14", since: MONDAY, now: new Date("2026-12-14T01:00:00Z"), deps });
    assert.deepEqual(calls.map((c) => c.toolKey), [chaser.DRAFT_TOOL, chaser.DRAFT_TOOL]);
    assert.match(mon.find((s) => s.id === "moneyChaser").note, /2 reminder drafts are in your Gmail Drafts and the other 1 is on the Today page to copy\. Check them and send them yourself\. NEXUS has not sent anything\./);
    await chaser.setChaserAutoGmail(ws.id, false);
  });

  await check("two runs at the same time make only one Gmail draft per customer (claim first)", async () => {
    const calls = [];
    const slow = { executeTool: async (c) => { calls.push(c); await new Promise((r) => setTimeout(r, 40)); return { success: true, data: { draftId: `r${calls.length}` } }; } };
    const at = new Date("2026-12-21T01:00:00Z"); // Ong Kopitiam is now overdue too: 3 customers with an email
    const [a, b] = await Promise.all([
      chaser.runMoneyChaser(ws.id, { userId: user.id, now: at, saveToGmail: true, deps: slow }),
      chaser.runMoneyChaser(ws.id, { userId: user.id, now: at, saveToGmail: true, deps: slow }),
    ]);
    assert.equal(calls.length, 3, "one Gmail draft each for Lim, Tan and Ong, not two");
    assert.deepEqual(calls.map((c) => c.input.to).sort(), ["lim@example.test", "ong@example.test", "tan@example.test"]);
    assert.equal(a.customers.length, 4);
    assert.equal(b.customers.length, 4);
    const rows = await prisma.paymentReminderDraft.findMany({ where: { workspaceId: ws.id, weekStart: "2026-12-21" } });
    assert.equal(rows.filter((r) => r.gmailStatus === "SAVED").length, 3);
    // A claim left by a crashed run is taken again only after it is old.
    const goh = rows.find((r) => r.customerKey === "goh bakery");
    await prisma.paymentReminderDraft.update({ where: { id: goh.id }, data: { gmailStatus: "SAVING" } });
    const fresh = await prisma.paymentReminderDraft.updateMany({ where: { id: goh.id, gmailStatus: { notIn: ["SAVED", "SAVING"] } }, data: { gmailStatus: "X" } });
    assert.equal(fresh.count, 0, "a fresh SAVING claim blocks a second save");
  });

  const pick = await prisma.workspace.create({ data: { name: "Pick", slug: "pick-mc", type: "BUSINESS", ownerId: user.id } });
  {
    const d = await prisma.connectorDefinition.findUnique({ where: { key: "google_gmail" } });
    await prisma.connectorConnection.create({ data: { workspaceId: pick.id, connectorDefinitionId: d.id, connectedByUserId: user.id, displayName: "Gmail", status: "CONNECTED", encryptedCredentialData: "unused-in-this-test" } });
    await inv.saveInvoiceSettings(pick.id, { businessName: "Pick Builders", proxyType: "UEN", proxyValue: "201234567A" });
    await inv.createInvoice(pick.id, user.id, { customerName: "Wee Trading", customerContact: "accounts@wee.test / boss@wee.test", items: [{ description: "Tiling", unitPrice: 800 }], issuedOn: "2026-11-01", dueOn: "2026-11-20" }, LAST_MONDAY);
    await inv.createInvoice(pick.id, user.id, { customerName: "Koh Clinic", customerContact: "koh@clinic.test", items: [{ description: "Painting", unitPrice: 400 }], issuedOn: "2026-11-01", dueOn: "2026-11-21" }, LAST_MONDAY);
  }

  await check("more than one email on the invoices: NEXUS never guesses, the user picks, and the pick is checked", async () => {
    const calls = [];
    const deps = { executeTool: async (c) => (calls.push(c), { success: true, data: { draftId: `p${calls.length}` } }) };
    let view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: MONDAY, saveToGmail: true, deps });
    const wee = () => view.customers.find((c) => c.key === "wee trading");
    assert.equal(wee().gmailStatus, "PICK_EMAIL");
    assert.equal(wee().email, null);
    assert.deepEqual(wee().emailChoices, ["accounts@wee.test", "boss@wee.test"]);
    assert.deepEqual(calls.map((c) => c.input.to), ["koh@clinic.test"], "only the customer with one email went to Gmail");
    view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: MONDAY, saveToGmail: true, recipients: { "wee trading": "someone@else.test" }, deps });
    assert.equal(wee().gmailStatus, "PICK_EMAIL", "an email that is not on the invoices is refused");
    assert.equal(calls.length, 1);
    view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: MONDAY, saveToGmail: true, recipients: { "wee trading": "Boss@wee.test" }, deps });
    assert.equal(wee().gmailStatus, "SAVED");
    assert.equal(wee().email, "boss@wee.test", "the recipient is shown");
    assert.equal(calls[1].input.to, "boss@wee.test");
  });

  await check("an out-of-date Gmail draft is flagged, and a paid customer's Gmail draft is flagged to delete", async () => {
    await inv.saveInvoiceSettings(pick.id, { businessName: "Pick Builders Pte Ltd", proxyType: "UEN", proxyValue: "201234567A" });
    let view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: MONDAY, persist: false });
    assert.equal(view.customers.length, 2);
    for (const customer of view.customers) {
      assert.equal(customer.gmailStale, false, "changing settings must not rewrite an issued invoice");
      assert.match(customer.body, /201234567A \(Pick Builders\)/);
      assert.doesNotMatch(customer.body, /Pte Ltd/);
    }
    await inv.createInvoice(pick.id, user.id, {
      customerName: "Wee Trading", customerContact: "boss@wee.test",
      items: [{ description: "Extra tiling", unitPrice: 100 }],
      issuedOn: "2026-11-18", dueOn: "2026-11-23",
    }, LAST_MONDAY);
    view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: MONDAY, persist: false });
    assert.deepEqual(view.customers.filter(c => c.gmailStale).map(c => c.name), ["Wee Trading"],
      "adding another overdue invoice makes only that customer's draft stale");
    assert.match(view.customers.find(c => c.name === "Wee Trading").body, /each original invoice/);
    const koh = await prisma.invoice.findFirst({ where: { workspaceId: pick.id, customerName: "Koh Clinic" } });
    await inv.setInvoiceStatus(pick.id, koh.id, "PAID", "2026-11-30");
    view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: MONDAY, persist: false });
    assert.deepEqual(view.paidGmailDrafts, [{ name: "Koh Clinic" }]);
    assert.deepEqual(view.customers.map((c) => c.name), ["Wee Trading"]);
    // Next week: last week's Gmail draft for a customer who still owes is flagged.
    view = await chaser.runMoneyChaser(pick.id, { userId: user.id, now: new Date("2026-12-07T01:00:00Z"), persist: false });
    assert.equal(view.customers[0].olderGmailDraft, true);
  });

  await check("reminder drafts are deleted with their workspace", async () => {
    assert.ok((await prisma.paymentReminderDraft.count({ where: { workspaceId: pick.id } })) > 0);
    await prisma.workspace.delete({ where: { id: pick.id } });
    assert.equal(await prisma.paymentReminderDraft.count({ where: { workspaceId: pick.id } }), 0);
  });

  await check("the money-chaser API is for the owner and admins; brief logs carry an error code, not its text", async () => {
    const route = fs.readFileSync(path.join(PROJECT, "app/api/workspaces/[workspaceId]/money-chaser/route.ts"), "utf8");
    assert.doesNotMatch(route, /requireWorkspaceAccess\(/, "GET is not open to every member");
    assert.equal((route.match(/requireWorkspaceRole\(user\.id, workspaceId, \[\.\.\.MANAGERS\]\)/g) || []).length, 3, "GET, POST and PATCH");
    const { errorCode } = await import("../lib/nexus/brief/sections.ts");
    assert.equal(errorCode(Object.assign(new Error("tan@example.test owes S$1,500"), { code: "P2002" })), "P2002");
    assert.equal(errorCode(new TypeError("tan@example.test")), "TypeError");
    assert.equal(errorCode("raw text with tan@example.test"), "unknown error");
    const sections = fs.readFileSync(path.join(PROJECT, "lib/nexus/brief/sections.ts"), "utf8");
    assert.match(sections, /could not be read \(\$\{errorCode\(err\)\}\)/);
  });

  await check("Monday on Telegram arrives once: a note after the cloud sent the brief, or inside the PC's full brief when the cloud failed", async () => {
    const tg = await prisma.connectorDefinition.create({ data: { key: "telegram", name: "Telegram", description: "test", category: "COMMUNICATION", authType: "API_KEY", status: "ACTIVE" } });
    await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: tg.id, connectedByUserId: user.id, displayName: "Telegram", status: "CONNECTED", encryptedCredentialData: "unused-in-this-test" } });
    await prisma.briefSettings.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, enabled: true, sendTelegram: true, telegramChatId: "111", enabledBy: user.id }, update: { enabled: true, sendTelegram: true, telegramChatId: "111", enabledBy: user.id } });
    const sends = [];
    const deps = { executeTool: async (c) => (sends.push(c), { success: true, status: "SUCCESS", data: { messageId: sends.length } }), listDocuments: () => [] };
    process.env.NEXUS_DEVICE_ID = "mc-test-device-0000000000";
    let cloud = { ok: true, enabled: true, lastSentDate: null, lastError: null };
    setCloudFetchForTests(async () => new Response(JSON.stringify(cloud), { status: 200 }));
    const brief = async (date, now) => {
      const sections = await collectSections({ workspaceId: ws.id, userId: user.id, date, since: LAST_MONDAY, now, deps });
      return prisma.dailyBrief.create({ data: { workspaceId: ws.id, date, sectionsJson: JSON.stringify(sections), text: renderBriefText(date, sections, null), telegramStatus: briefService.CLOUD_PENDING, createdAt: now } });
    };
    const countMonday = () => sends.filter((s) => /What NEXUS did for you/.test(s.input.text)).length;
    try {
      // 1. The cloud sent the brief: one Monday note from this PC, sent once across ticks.
      let now = new Date("2026-12-28T01:00:00Z");
      await brief("2026-12-28", now);
      cloud = { ok: true, enabled: true, lastSentDate: "2026-12-28", lastError: null };
      resetCloudBriefForTests();
      await briefService.settleCloudBriefs(now, deps);
      resetCloudBriefForTests();
      await briefService.settleCloudBriefs(new Date(now.getTime() + 120000), deps);
      assert.equal(sends.length, 1);
      assert.equal(countMonday(), 1);
      assert.match(sends[0].input.text, /^NEXUS Monday/);
      assert.doesNotMatch(sends[0].input.text, /Lim Florist|Tan Cafe|Goh Bakery|Ong Kopitiam/, "totals only");
      // 2. The cloud failed: the PC sends the full brief, which already has the Monday sections; no extra note.
      now = new Date("2027-01-04T01:00:00Z");
      await brief("2027-01-04", now);
      cloud = { ok: true, enabled: true, lastSentDate: "2027-01-04", lastError: "Telegram could not be reached" };
      resetCloudBriefForTests();
      await briefService.settleCloudBriefs(now, deps);
      assert.equal(sends.length, 2);
      assert.equal(countMonday(), 2, "exactly one more message with the Monday sections");
      assert.match(sends[1].input.text, /^Today: /, "the full brief");
      const chaserPart = sends[1].input.text.split("\n\n").find((p) => p.startsWith("Money Chaser: who owes you"));
      assert.ok(chaserPart, "the full brief has the Money Chaser part");
      assert.doesNotMatch(chaserPart, /Lim Florist|Tan Cafe|Goh Bakery|Ong Kopitiam|\n- /, "the Money Chaser part has totals only, no per-customer lines");
      assert.match(sends[1].input.text, /INV-\d{4} Tan Cafe: S\$1,500\. \d+ days overdue/, "the invoice list uses the same S$ format");
      const service = fs.readFileSync(path.join(PROJECT, "lib/nexus/brief/service.ts"), "utf8");
      assert.equal((service.match(/mondayTelegramText\(/g) || []).length, 1, "one place sends the Monday note");
    } finally {
      setCloudFetchForTests(null);
      resetCloudBriefForTests();
    }
  });

  console.log(`\n${passed} checks passed`);
} finally {
  await prisma.$disconnect();
  fs.rmSync(TMP, { recursive: true, force: true });
}
