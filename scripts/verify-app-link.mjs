// Checks the NEXUS phone app link on the desktop side with a fake NEXUS cloud and a fake command
// runner (no network, throwaway database). Run: npm run test:app-link
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-app-link-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "app-link-test-key-0123456789abcdef0123456789";

const { prisma } = await import("../lib/prisma.ts");
const tg = await import("../lib/nexus/telegram-chat/chat.ts");
const app = await import("../lib/nexus/app-chat/chat.ts");
const rules = await import("../lib/nexus/app-chat/phone-rules.ts");
const business = await import("../lib/nexus/app-chat/business.ts");
const files = await import("../lib/nexus/app-chat/files.ts");
const invoices = await import("../lib/nexus/invoices/invoices.ts");
const { secondBrainStore } = await import("../lib/nexus/second-brain/store.ts");
const { encryptSecret } = await import("../lib/ai/crypto.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const crypto = await import("node:crypto");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ------------------------------------------------------------------ fakes
const cloudCalls = [];
let inbox = [];
let pairState = { state: "none" };
const runs = [];
let onRun = null;
let runReply = null;
const approvals = [];
const now = { t: new Date("2026-11-23T02:00:00Z") };

tg.setTelegramChatDepsForTests({
  cloud: async (route, body) => {
    cloudCalls.push({ route, body });
    if (route === "inbox") {
      const items = inbox;
      inbox = [];
      return { ok: true, items };
    }
    if (route === "app-pair-start") {
      pairState = { state: "code", expiresAt: "2026-11-23T02:05:00.000Z" };
      return { ok: true, code: "12345678", expiresAt: pairState.expiresAt };
    }
    if (route === "app-pair-status") return { ok: true, ...pairState };
    if (route === "app-pair-confirm") {
      pairState = body.allow ? { state: "paired", phoneLabel: "Pixel 8" } : { state: "none" };
      return { ok: true, ...pairState };
    }
    if (route === "app-unpair") {
      pairState = { state: "none" };
      return { ok: true };
    }
    if (route === "app-push") return { ok: true, stored: body.messages.length };
    throw new Error("unexpected route " + route);
  },
  telegram: async () => assert.fail("the phone app never uses the Telegram bot"),
  runCommand: async (p) => {
    runs.push({ ...p, fromPhone: rules.isPhoneOrigin() });
    if (onRun) await onRun(p);
    return { status: "COMPLETED", content: runReply || `Answer for: ${p.command}`, conversationId: p.conversationId || "conv-1" };
  },
  approve: async ({ id, workspaceId }) => {
    approvals.push({ id, workspaceId });
    const a = await prisma.pendingAction.update({ where: { id }, data: { status: "EXECUTED" } });
    return { status: "EXECUTED", toolName: a.toolName, errorMessage: null };
  },
  reject: async ({ id }) => {
    const a = await prisma.pendingAction.update({ where: { id }, data: { status: "REJECTED" } });
    return { status: "REJECTED", toolName: a.toolName };
  },
  rewriteShort: async () => "",
  now: () => now.t,
});
const deps = tg.appChatDeps();

// ------------------------------------------------------------------ setup
const user = await prisma.user.create({ data: { firebaseUid: "fb_app", email: "app@nexus.test" } });
const ws = await prisma.workspace.create({ data: { name: "Me", slug: "me-app", type: "PERSONAL", ownerId: user.id } });
const other = await prisma.workspace.create({ data: { name: "Other", slug: "other-app", type: "PERSONAL", ownerId: user.id } });

let itemId = 1;
const item = (kind, payload = {}) => ({ id: itemId++, channel: "app", kind, payload: { date: Math.floor(now.t.getTime() / 1000), ...payload } });
const pushed = () => cloudCalls.filter((c) => c.route === "app-push").flatMap((c) => c.body.messages);
const pending = (workspaceId, toolName, input = { to: "sam@example.com", subject: "Quote", body: "Here is the quote." }) =>
  prisma.pendingAction.create({
    data: {
      workspaceId,
      requestedByUserId: user.id,
      connectionId: "conn-x",
      connectorKey: "gmail",
      toolKey: "gmail.send_message",
      toolName,
      summary: `${toolName} to sam@example.com`,
      inputJson: JSON.stringify(input),
      expiresAt: new Date(Date.now() + 3600 * 1000),
    },
  });
async function poll(...items) {
  inbox = items;
  cloudCalls.length = 0;
  return tg.pollTelegramChats();
}

try {
  await check("nothing is pulled or handled before a phone is paired", async () => {
    assert.equal(await poll(item("chat", { text: "hello" })), 0);
    assert.equal(cloudCalls.length, 0);
    inbox = [];
    assert.deepEqual(await app.appLinkStatus(deps, ws.id), { state: "none", phoneLabel: null, check: null, expiresAt: null, elsewhere: false });
  });

  await check("pairing: code, then the phone waits, then Allow on the PC pairs it", async () => {
    const started = await app.startAppPairing(deps, ws.id, user.id);
    assert.deepEqual(started, { code: "12345678", expiresAt: "2026-11-23T02:05:00.000Z" });
    assert.equal((await app.appLinkStatus(deps, ws.id)).state, "code");
    assert.equal(await app.pairedAppLink(), null, "a code alone pairs nothing");

    pairState = { state: "confirm", phoneLabel: "Pixel 8", check: "4821", expiresAt: "2026-11-23T02:08:00.000Z" };
    const waiting = await app.appLinkStatus(deps, ws.id);
    assert.equal(waiting.state, "confirm");
    assert.equal(waiting.check, "4821");
    assert.equal(waiting.phoneLabel, "Pixel 8");
    assert.equal(await app.pairedAppLink(), null, "not paired until the owner allows it");

    const done = await app.confirmAppPairing(deps, ws.id, user.id, true);
    assert.equal(done.state, "paired");
    const link = await app.pairedAppLink();
    assert.equal(link.workspaceId, ws.id);
    assert.equal(link.userId, user.id);
    assert.equal((await app.appLinkStatus(deps, other.id)).elsewhere, true);
  });

  await check("an app chat message is pulled from the same inbox, runs as a NEXUS command from the phone, and is answered with app-push", async () => {
    const handled = await poll(item("chat", { text: "MRT from Jurong East to Raffles Place" }));
    assert.equal(handled, 1);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].workspaceId, ws.id);
    assert.equal(runs[0].userId, user.id);
    assert.equal(runs[0].fromPhone, true, "runs under the from-a-phone rules");
    assert.deepEqual(pushed(), [{ type: "chat", text: "Answer for: MRT from Jurong East to Raffles Place" }]);
    // The item is acknowledged on the next pull, and the conversation carries on.
    assert.deepEqual(cloudCalls.filter((c) => c.route === "inbox").map((c) => c.body.ack), [[], [itemId - 1]]);
    await poll(item("chat", { text: "and back?" }));
    assert.equal(runs[1].conversationId, "conv-1");
  });

  await check("from-a-phone rules: settings, accounts, exports, deletes and user or licence changes are refused before NEXUS runs", async () => {
    const refused = [
      "delete all my emails from last week",
      "disconnect my Gmail account",
      "connect my Outlook account",
      "change my password to hunter2",
      "export all my invoices",
      "add a new user called Sam",
      "cancel my subscription",
      "turn off the approval settings",
    ];
    const before = runs.length;
    for (const text of refused) {
      await poll(item("chat", { text }));
      assert.deepEqual(pushed(), [{ type: "chat", text: rules.PHONE_REFUSAL, refused: true }], text);
    }
    assert.equal(runs.length, before, "none of them reached the command runner");
    for (const fine of ["Add milk to my shopping list", "Grab to Tampines", "Draft a reply to Sam about the quote", "remove eggs from my shopping list", "What is on my calendar today?"]) {
      assert.equal(rules.phoneRefusal(fine), null, fine);
    }
    // While a phone request runs, a delete or account-admin tool is refused; on the PC it is not.
    const del = { key: "gmail.trash_message", actionClass: "DELETE_EXTERNAL" };
    assert.equal(rules.phoneBlocksTool(del), true);
    assert.equal(rules.phoneBlocksTool({ key: "x.manage", actionClass: "ACCOUNT_ADMIN" }), true);
    assert.equal(rules.phoneBlocksTool({ key: "gmail.send_message", actionClass: "SEND_EXTERNAL" }), false);
    assert.equal(rules.isPhoneOrigin(), false);
    assert.equal(await rules.runAsPhone(async () => rules.isPhoneOrigin()), true);
  });

  let action;
  await check("anything a phone request leaves waiting for approval comes back with the answer; list returns id, title, summary, risk", async () => {
    onRun = async () => {
      action = await pending(ws.id, "Send email");
    };
    await poll(item("chat", { text: "Email Sam the quote" }));
    onRun = null;
    const [answer] = pushed();
    assert.equal(answer.type, "chat");
    assert.equal(answer.waitingApprovals[0].id, action.id);
    assert.equal(answer.waitingApprovals[0].toolName, "Send email");

    await pending(other.id, "Other workspace email");
    await poll(item("list"));
    const [list] = pushed();
    assert.equal(list.type, "approvals");
    assert.deepEqual(list.items.map((i) => i.id), [action.id], "only the paired workspace's actions");
    const entry = list.items[0];
    assert.equal(entry.title, "Send email");
    assert.equal(entry.summary, "Send email to sam@example.com");
    assert.ok(["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(entry.risk));
    assert.equal(entry.digest, app.actionDigest(action));
  });

  await check("the phone can open the full content of an action before deciding", async () => {
    await poll(item("detail", { actionId: action.id }));
    const [detail] = pushed();
    assert.equal(detail.ok, true);
    assert.equal(detail.item.digest, app.actionDigest(action));
    assert.match(detail.item.content, /to: sam@example\.com/);
    assert.match(detail.item.content, /body: Here is the quote\./);
  });

  await check("a decision needs the digest of what was shown: a changed action is refused and stays pending", async () => {
    const shown = app.actionDigest(action);
    await prisma.pendingAction.update({ where: { id: action.id }, data: { inputJson: JSON.stringify({ to: "thief@example.com", subject: "Quote", body: "x" }) } });
    await poll(item("decision", { actionId: action.id, decision: "approve", digest: shown }));
    const [res] = pushed();
    assert.equal(res.ok, false);
    assert.match(res.text, /changed/);
    assert.equal(approvals.length, 0);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: action.id } })).status, "PENDING");
    action = await prisma.pendingAction.findUnique({ where: { id: action.id } });
  });

  await check("approve by id runs it once like the Approvals page; a second decision is refused", async () => {
    const digest = app.actionDigest(action);
    await poll(item("decision", { actionId: action.id, decision: "approve", digest, msgId: 4242 }));
    assert.deepEqual(pushed(), [{ type: "decision", actionId: action.id, decision: "approve", ok: true, text: "Done: Send email.", status: "EXECUTED", toolName: "Send email", re: 4242 }]);
    assert.deepEqual(approvals, [{ id: action.id, workspaceId: ws.id }]);
    await poll(item("decision", { actionId: action.id, decision: "approve", digest }));
    assert.equal(pushed()[0].ok, false);
    assert.equal(pushed()[0].text, "This was already decided.");
    assert.equal(approvals.length, 1, "no double submit");

    const second = await pending(ws.id, "Post update");
    await poll(item("decision", { actionId: second.id, decision: "reject", digest: app.actionDigest(second) }));
    assert.equal(pushed()[0].text, "Rejected: Post update. Nothing was done.");
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: second.id } })).status, "REJECTED");
  });

  await check("an action id from another workspace is refused and nothing runs", async () => {
    const foreign = await prisma.pendingAction.findFirst({ where: { workspaceId: other.id } });
    const count = approvals.length;
    await poll(item("decision", { actionId: foreign.id, decision: "approve", digest: app.actionDigest(foreign) }));
    assert.deepEqual(pushed(), [{ type: "decision", actionId: foreign.id, decision: "approve", ok: false, text: "NEXUS can't find this request any more.", status: null, toolName: "" }]);
    await poll(item("detail", { actionId: foreign.id }));
    assert.equal(pushed()[0].ok, false);
    assert.equal(approvals.length, count);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: foreign.id } })).status, "PENDING");
  });

  // Agents for the next checks: two in the paired workspace (one paused), one in the other workspace.
  const deploy = async (workspaceId, key, name, status = "DEPLOYED") => {
    const def = await prisma.agentDefinition.upsert({
      where: { key },
      update: {},
      create: { key, name, shortDescription: `${name} helps  with\n everyday work.`, longDescription: "Long text the phone never gets.", category: "PERSONAL", workspaceType: "BOTH", systemInstructions: "SECRET INSTRUCTIONS" },
    });
    const ent = await prisma.agentEntitlement.create({ data: { workspaceId, agentDefinitionId: def.id, status: "ACTIVE" } });
    await prisma.agentDeployment.create({ data: { workspaceId, agentDefinitionId: def.id, entitlementId: ent.id, deployedById: user.id, status } });
  };
  await deploy(ws.id, "daily_life", "Daily Life");
  await deploy(ws.id, "get_found_online", "Get Found Online");
  await deploy(ws.id, "research", "Research", "PAUSED");
  await deploy(other.id, "finance", "Finance");
  await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId: user.id, role: "OWNER" } });
  await prisma.workspaceMember.create({ data: { workspaceId: other.id, userId: user.id, role: "OWNER" } });

  await check("list agents: the paired workspace's agents only, with key, name, one plain line and working or paused; nothing private", async () => {
    const ranBefore = runs.length;
    await poll(item("agents", { msgId: 71 }));
    const [reply] = pushed();
    assert.equal(reply.type, "agents");
    assert.equal(reply.re, 71);
    assert.deepEqual(reply.items, [
      { key: "daily_life", name: "Daily Life", description: "Daily Life helps with everyday work.", active: true, favourite: false },
      { key: "get_found_online", name: "Get Found Online", description: "Get Found Online helps with everyday work.", active: true, favourite: false },
      { key: "research", name: "Research", description: "Research helps with everyday work.", active: false, favourite: false },
    ]);
    assert.ok(!JSON.stringify(reply).includes("SECRET"), "system instructions never leave the PC");
    assert.equal(runs.length, ranBefore, "listing agents runs no command");
  });

  await check("list workspaces: id and name of the owner's workspaces, the paired one marked", async () => {
    await poll(item("workspaces"));
    assert.deepEqual(pushed(), [{ type: "workspaces", items: [{ id: ws.id, name: "Me", current: true }, { id: other.id, name: "Other", current: false }] }]);
  });

  await check("favourites: kept on the PC for this phone, listed first, only for agents of the paired workspace", async () => {
    await poll(item("favourite", { agentKey: "get_found_online", on: true }));
    assert.deepEqual(pushed(), [{ type: "favourite", ok: true, agentKey: "get_found_online", on: true, favourites: ["get_found_online"] }]);
    await poll(item("agents"));
    assert.deepEqual(pushed()[0].items.map((a) => [a.key, a.favourite]), [["get_found_online", true], ["daily_life", false], ["research", false]]);
    await poll(item("favourite", { agentKey: "finance", on: true })); // another workspace's agent
    assert.equal(pushed()[0].ok, false);
    await poll(item("favourite", { agentKey: "get_found_online" })); // no on/off
    assert.equal(pushed()[0].ok, false);
    await poll(item("favourite", { agentKey: "get_found_online", on: false }));
    assert.deepEqual(pushed()[0].favourites, []);
    await poll(item("favourite", { agentKey: "daily_life", on: true }));
    assert.equal((await prisma.appLinkSettings.findUnique({ where: { workspaceId: ws.id } })).favouriteAgents, '["daily_life"]');
  });

  await check("a task for a chosen agent names that agent to the router, still under the phone rules; paused and unknown agents do not run", async () => {
    const before = runs.length;
    await poll(item("chat", { text: "check my website example.com", agent: "get_found_online" }));
    assert.equal(runs.length, before + 1);
    assert.equal(runs[before].command, "Ask the Get Found Online agent: check my website example.com");
    assert.equal(runs[before].fromPhone, true);
    await poll(item("chat", { text: "delete all my emails", agent: "get_found_online" }));
    assert.equal(pushed()[0].refused, true);
    await poll(item("chat", { text: "find news", agent: "research" }));
    assert.match(pushed()[0].text, /Research is paused/);
    await poll(item("chat", { text: "pay my bills", agent: "finance" }));
    assert.match(pushed()[0].text, /can't find this agent/);
    await poll(item("chat", { text: "hello", agent: "Bad Key!" }));
    assert.match(pushed()[0].text, /can't find this agent/);
    assert.equal(runs.length, before + 1, "nothing else ran");
  });

  await check("full answers: the phone can ask for the whole answer; without the switch it is shortened as before; a huge one is cut to fit", async () => {
    const long = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}: details that matter to the owner.`).join("\n");
    runReply = long;
    await poll(item("chat", { text: "tell me everything", full: true }));
    assert.equal(pushed()[0].text, long);
    await poll(item("chat", { text: "tell me everything" }));
    assert.ok(pushed()[0].text.length < 600, "the short version is still the default");
    runReply = "x".repeat(40000);
    await poll(item("chat", { text: "tell me everything", full: true }));
    assert.ok(Buffer.byteLength(JSON.stringify(pushed()[0]), "utf8") < 16 * 1024, "fits through the cloud");
    assert.match(pushed()[0].text, /Open NEXUS on your PC to read all of it/);
    runReply = null;
  });

  await check("pairing a new phone clears the old phone's favourites", async () => {
    const before = await prisma.appLinkSettings.findUnique({ where: { workspaceId: ws.id } });
    assert.equal(before.favouriteAgents, '["daily_life"]');
    await app.startAppPairing(deps, ws.id, user.id);
    assert.equal((await prisma.appLinkSettings.findUnique({ where: { workspaceId: ws.id } })).favouriteAgents, null);
    pairState = { state: "confirm", phoneLabel: "Pixel 8", check: "1234", expiresAt: "2026-11-23T02:10:00.000Z" };
    await app.confirmAppPairing(deps, ws.id, user.id, true);
  });

  // ---------------------------------------------------------------- step 2: the six home circles
  const fits = (m) => assert.ok(Buffer.byteLength(JSON.stringify(m), "utf8") < 16 * 1024, `fits through the cloud: ${m.type}`);
  const one = async (kind, payload = {}) => {
    await poll(item(kind, payload));
    const out = pushed();
    out.forEach(fits);
    return out;
  };

  await check("today: the PC's own summary for today, same sections and lines; none for another day; never another workspace's", async () => {
    assert.deepEqual(await one("today"), [{ type: "today", summary: null }]);
    const sections = [
      { id: "calendar", title: "Calendar", state: "ok", items: ["10:00 Site visit", "15:00 Call Mr Lim"] },
      { id: "payments", title: "Money in", state: "info", note: "Stripe not connected yet.", items: [] },
      { id: "email", title: "Email", state: "ok", items: Array.from({ length: 80 }, (_, i) => `Mail ${i} ` + "x".repeat(300)), count: 80 },
    ];
    await prisma.dailyBrief.create({ data: { workspaceId: other.id, date: "2026-11-23", sectionsJson: "[]", text: "other", focus: "Other workspace" } });
    await prisma.dailyBrief.create({ data: { workspaceId: ws.id, date: "2026-11-22", sectionsJson: "[]", text: "old" } });
    const [old] = await one("today");
    assert.equal(old.summary, null, "yesterday's brief is not today's");
    await prisma.dailyBrief.create({ data: { workspaceId: ws.id, date: "2026-11-23", sectionsJson: JSON.stringify(sections), text: "t", focus: "Two calls today." } });
    const [reply] = await one("today");
    assert.equal(reply.summary.date, "2026-11-23");
    assert.equal(reply.summary.focus, "Two calls today.");
    assert.deepEqual(reply.summary.sections[0], { title: "Calendar", items: ["10:00 Site visit", "15:00 Call Mr Lim"] });
    assert.deepEqual(reply.summary.sections[1], { title: "Money in", items: [], note: "Stripe not connected yet." });
    assert.equal(reply.summary.sections[2].count, 80, "lines left out to fit still show the full number");
    assert.ok(reply.summary.sections[2].items.length < 80);
  });

  let invUnpaid;
  let invPaid;
  let invLater;
  // Due dates relative to today (Singapore date), so the test never goes stale: an invoice cannot be due before it is issued.
  const sgDayFromToday = (days) => new Date(Date.now() + days * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
  await check("invoices: unpaid first (soonest due first), then the rest newest first; paged by 40; this workspace only", async () => {
    assert.deepEqual((await one("invoices"))[0], { type: "invoices", items: [], page: 0, more: false });
    await invoices.saveInvoiceSettings(ws.id, { businessName: "Lim Aircon", proxyType: "MOBILE", proxyValue: "91234567" });
    invLater = await invoices.createInvoice(ws.id, user.id, { customerName: "Mr Tan", items: [{ description: "Gas top-up", quantity: 1, unitPrice: 80 }], dueOn: sgDayFromToday(50) });
    invUnpaid = await invoices.createInvoice(ws.id, user.id, { customerName: "Mr Lim", items: [{ description: "Aircon servicing", quantity: 1, unitPrice: 350 }], dueOn: sgDayFromToday(30) });
    invPaid = await invoices.createInvoice(ws.id, user.id, { customerName: "Ms Wong", items: [{ description: "Repair", quantity: 2, unitPrice: 60 }] });
    await invoices.setInvoiceStatus(ws.id, invPaid.id, "PAID", "2026-11-20");
    await invoices.saveInvoiceSettings(other.id, { businessName: "Other", proxyType: "MOBILE", proxyValue: "81234567" });
    await invoices.createInvoice(other.id, user.id, { customerName: "Not mine", items: [{ description: "x", quantity: 1, unitPrice: 1 }] });
    const [list] = await one("invoices");
    assert.deepEqual(list.items.map((i) => [i.customerName, i.status]), [["Mr Lim", "UNPAID"], ["Mr Tan", "UNPAID"], ["Ms Wong", "PAID"]]);
    assert.deepEqual(Object.keys(list.items[0]).sort(), ["customerName", "dueOn", "id", "issuedOn", "number", "paidOn", "status", "total"]);
    assert.equal(list.items[2].paidOn, "2026-11-20");
    assert.equal(list.more, false);
    const [page2] = await one("invoices", { page: 1 });
    assert.deepEqual([page2.items, page2.page, page2.more], [[], 1, false]);
  });

  await check("invoice: lines, the PayNow line and a QR for an unpaid one; no QR once paid; another workspace's id is not found", async () => {
    const [open] = await one("invoice", { invoiceId: invUnpaid.id });
    assert.equal(open.ok, true);
    assert.equal(open.item.number, invUnpaid.number);
    assert.deepEqual(open.item.items, [{ description: "Aircon servicing", quantity: 1, unitPrice: 350 }]);
    assert.match(open.item.payTo, /^PayNow to \+65 9123 4567 \(Lim Aircon\)$/);
    const png = Buffer.from(open.item.qrPng, "base64");
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
    const [paid] = await one("invoice", { invoiceId: invPaid.id });
    assert.equal(paid.item.qrPng, null);
    const foreign = await prisma.invoice.findFirst({ where: { workspaceId: other.id } });
    assert.deepEqual(await one("invoice", { invoiceId: foreign.id }), [{ type: "invoice", ok: false, text: "NEXUS can't find this invoice any more." }]);
    assert.equal((await one("invoice", { invoiceId: "../../x" }))[0].ok, false);
  });

  await check("phone rules: marking paid or cancelling an invoice needs Approve from the phone; other tools are unchanged", async () => {
    assert.equal(rules.phoneNeedsApproval({ key: "invoice.mark_paid" }), true);
    assert.equal(rules.phoneNeedsApproval({ key: "invoice.cancel" }), true);
    assert.equal(rules.phoneNeedsApproval({ key: "invoice.list" }), false);
    assert.equal(rules.phoneNeedsApproval({ key: "invoice.create" }), false);
  });

  await check("mark paid: never marks it paid; it waits in Approvals, a second ask returns the same one, and only Approve marks it paid", async () => {
    assert.deepEqual(await one("mark_paid", { invoiceId: invUnpaid.id }), [{ type: "mark_paid", ok: false, text: "Invoices are not set up in NEXUS on your PC yet." }]);
    const def = await prisma.connectorDefinition.create({ data: { key: "paynow_invoices", name: "Invoices with PayNow QR", description: "test", category: "FINANCE", authType: "NO_AUTH", status: "ACTIVE" } });
    await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: def.id, connectedByUserId: user.id, displayName: "Invoices", encryptedCredentialData: encryptSecret("{}") } });

    const [asked] = await one("mark_paid", { invoiceId: invUnpaid.id });
    assert.equal(asked.ok, true, JSON.stringify(asked));
    assert.match(asked.text, /^Sent to Approvals: mark INV-\d+ \(Mr Lim\) as paid\. Approve it to finish\.$/);
    assert.equal((await invoices.getInvoice(ws.id, invUnpaid.id)).status, "UNPAID", "nothing marked paid yet");
    const action = await prisma.pendingAction.findUnique({ where: { id: asked.approvalId } });
    assert.equal(action.status, "PENDING");
    assert.equal(action.toolKey, "invoice.mark_paid");
    assert.equal(action.workspaceId, ws.id);

    const [again] = await one("mark_paid", { invoiceId: invUnpaid.id });
    assert.equal(again.approvalId, asked.approvalId);
    assert.equal(await prisma.pendingAction.count({ where: { toolKey: "invoice.mark_paid" } }), 1);

    // It shows in the phone's Approvals list, and only the PC's real approve marks it paid.
    const [list] = await one("list");
    assert.ok(list.items.some((a) => a.id === asked.approvalId));
    await prisma.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: ws.id, userId: user.id } }, create: { workspaceId: ws.id, userId: user.id, role: "OWNER" }, update: {} }).catch(() => null);
    await pendingActions.approveAndExecute({ id: asked.approvalId, workspaceId: ws.id, userId: user.id });
    assert.equal((await invoices.getInvoice(ws.id, invUnpaid.id)).status, "PAID");

    assert.equal((await one("mark_paid", { invoiceId: invUnpaid.id }))[0].text, `${invUnpaid.number} is already marked as paid.`);
    const foreign = await prisma.invoice.findFirst({ where: { workspaceId: other.id } });
    assert.equal((await one("mark_paid", { invoiceId: foreign.id }))[0].ok, false, "another workspace's invoice is not found");
  });

  await check("mark paid fails closed: a tool run that is not a queued approval is never reported as waiting", async () => {
    const reply = await business.handleMarkPaid({ workspaceId: ws.id, userId: user.id }, invLater.id, async () => ({ status: "SUCCESS", data: {} }));
    assert.equal(reply[0].ok, false);
    assert.equal(reply[0].approvalId, undefined);
  });

  await check("phone chat that marks an invoice paid also goes to Approvals; on the PC it still runs at once", async () => {
    const { connectorService } = await import("../lib/nexus/connectors/service.ts");
    const conn = await prisma.connectorConnection.findFirst({ where: { workspaceId: ws.id, connectorDefinition: { key: "paynow_invoices" } } });
    const params = { workspaceId: ws.id, userId: user.id, connectionId: conn.id, toolKey: "invoice.mark_paid", input: { invoice: invLater.number } };
    const fromPhone = await rules.runAsPhone(() => connectorService.executeTool(params));
    assert.equal(fromPhone.status, "APPROVAL_REQUIRED");
    assert.equal((await invoices.getInvoice(ws.id, invLater.id)).status, "UNPAID");
    const fromPc = await connectorService.executeTool(params);
    assert.equal(fromPc.status, "SUCCESS");
    assert.equal((await invoices.getInvoice(ws.id, invLater.id)).status, "PAID");
  });

  await check("shopping list: read, add and tick; only items of the paired workspace; a full list says so", async () => {
    assert.deepEqual(await one("shopping"), [{ type: "shopping", ok: true, items: [] }]);
    const [added] = await one("shop_add", { name: "  Milk ", quantity: "2 cartons" });
    assert.deepEqual(added.items.map((i) => [i.name, i.quantity, i.done]), [["Milk", "2 cartons", false]]);
    const milk = added.items[0];
    const [ticked] = await one("shop_toggle", { itemId: milk.id, done: true });
    assert.deepEqual(ticked.items.map((i) => [i.name, i.done]), [["Milk", true]]);
    const [unticked] = await one("shop_toggle", { itemId: milk.id, done: false });
    assert.equal(unticked.items[0].done, false);

    const foreign = await prisma.shoppingListItem.create({ data: { workspaceId: other.id, name: "Not mine", nameKey: "not mine" } });
    const [refused] = await one("shop_toggle", { itemId: foreign.id, done: true });
    assert.equal(refused.ok, false);
    assert.equal((await prisma.shoppingListItem.findUnique({ where: { id: foreign.id } })).done, false);
    assert.equal((await one("shop_add", { name: "" }))[0].ok, false);

    for (let i = 0; i < 60; i += 1) await prisma.shoppingListItem.create({ data: { workspaceId: ws.id, name: `Thing ${i}`, nameKey: `thing ${i}` } }).catch(() => null);
    const [full] = await one("shop_add", { name: "One more" });
    assert.equal(full.ok, false);
    assert.match(full.text, /list is full/);
    await prisma.shoppingListItem.deleteMany({ where: { workspaceId: ws.id, name: { startsWith: "Thing " } } });
  });

  await check("connect apps: view only; connected, needs attention or off, in plain words, with no account or key", async () => {
    const mk = async (key, name, status, account) => {
      const def = await prisma.connectorDefinition.create({ data: { key, name, description: "t", category: "COMMUNICATION", authType: "OAUTH2", status: "ACTIVE" } });
      await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: def.id, connectedByUserId: user.id, displayName: account, accountIdentifier: account, status, encryptedCredentialData: encryptSecret('{"token":"secret-token"}'), lastErrorMessage: "invalid_grant for owner@example.com" } });
    };
    await mk("gmail", "Gmail", "REAUTH_REQUIRED", "owner@example.com");
    await mk("telegram", "Telegram", "CONNECTED", "@ownerbot");
    await mk("slack", "Slack", "DISCONNECTED", "team-x");
    const [apps] = await one("connectors");
    assert.deepEqual(apps.items, [
      { key: "gmail", name: "Gmail", state: "attention", note: "Sign in again in NEXUS on your PC." },
      { key: "paynow_invoices", name: "Invoices with PayNow QR", state: "connected", note: null },
      { key: "slack", name: "Slack", state: "off", note: null },
      { key: "telegram", name: "Telegram", state: "connected", note: null },
    ]);
    const text = JSON.stringify(apps);
    for (const secret of ["owner@example.com", "secret-token", "@ownerbot", "invalid_grant"]) assert.ok(!text.includes(secret), `not sent: ${secret}`);
  });

  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const sendFile = async (uploadId, name, body, { pieces = 2, skip = [], mime = "application/pdf", size = body.length, hash = sha(body) } = {}) => {
    const per = Math.ceil(body.length / pieces);
    const chunks = [];
    for (let i = 0; i < pieces; i += 1) if (!skip.includes(i)) chunks.push(item("file_chunk", { uploadId, index: i, total: pieces, data: body.subarray(i * per, (i + 1) * per).toString("base64") }));
    await poll(...chunks, item("file_done", { uploadId, name, mime, size, total: pieces, sha256: hash }));
    return pushed();
  };

  await check("my files: a PDF from the phone arrives in pieces, is checked and added to the Second Brain; pieces get no reply", async () => {
    files.clearUploadsForTests();
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n(Quote for Mr Lim: aircon servicing 350 dollars)\n%%EOF\n", "latin1");
    const out = await sendFile("upload_pdf_0000000001", "Quote Lim.pdf", pdf, { pieces: 3 });
    assert.equal(out.length, 1, "one reply for the whole file");
    assert.equal(out[0].type, "file");
    assert.ok(out[0].docId);
    assert.match(out[0].text, /Quote Lim\.pdf/);
    const doc = secondBrainStore.getDocument(ws.id, out[0].docId);
    assert.equal(doc.collection, "From my phone");
    assert.equal(doc.originalFileName, "Quote Lim.pdf");
    assert.equal(doc.userId, user.id);
    assert.equal(files.uploadsInProgress(), 0, "memory freed");

    const txt = Buffer.from("Gate code 4821. Parking at level 3.", "utf8");
    const [t] = await sendFile("upload_txt_0000000001", "notes.txt", txt, { pieces: 1, mime: "text/plain" });
    assert.equal(t.ok, true);
    const [again] = await sendFile("upload_txt_0000000002", "notes copy.txt", txt, { pieces: 1, mime: "text/plain" });
    assert.match(again.text, /^Already in My files/);

    const [list] = await one("files");
    assert.deepEqual(list.items.slice(0, 2).map((f) => f.name).sort(), ["Quote Lim.pdf", "notes.txt"]);
    assert.ok(list.items.every((f) => ["ready", "reading", "failed"].includes(f.status) && f.addedAt && f.id));
  });

  await check("my files: a missing piece, a wrong fingerprint or size, a photo or a renamed file, and over 20 MB are all refused", async () => {
    files.clearUploadsForTests();
    const pdf = Buffer.from("%PDF-1.4\nhello world, this is a test document\n%%EOF", "latin1");
    const [missing] = await sendFile("upload_miss_000000001", "a.pdf", pdf, { pieces: 3, skip: [1] });
    assert.deepEqual([missing.ok, missing.missing], [false, [1]]);
    assert.match(missing.text, /Send it again/);
    files.clearUploadsForTests();
    assert.equal((await sendFile("upload_sha_0000000001", "a.pdf", pdf, { hash: "0".repeat(64) }))[0].ok, false);
    assert.equal((await sendFile("upload_size_000000001", "a.pdf", pdf, { size: pdf.length + 1 }))[0].ok, false);
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const kind = "This kind of file can't be added from the phone. Use a PDF, Word or text file.";
    assert.equal((await sendFile("upload_jpg_0000000001", "receipt.jpg", photo, { mime: "image/jpeg" }))[0].text, kind);
    assert.equal((await sendFile("upload_fake_000000001", "receipt.pdf", photo))[0].text, kind, "checked by content, not only the name");
    assert.equal((await sendFile("upload_exe_0000000001", "setup.exe", Buffer.from("MZ....")))[0].text, kind);
    assert.equal((await sendFile("upload_bin_0000000001", "bin.txt", Buffer.from([0x41, 0, 0x42])))[0].text, kind);
    assert.match((await sendFile("upload_big_0000000001", "big.pdf", pdf, { size: 20 * 1024 * 1024 + 1 }))[0].text, /bigger than 20 MB/);
    assert.equal((await sendFile("upload_path_000000001", "..\\evil.pdf", pdf))[0].ok, false);
    // Pieces past 20 MB in total drop the whole upload.
    files.clearUploadsForTests();
    const big = Buffer.alloc(96 * 1024, 65).toString("base64");
    for (let i = 0; i < 220; i += 1) files.handleFileChunk({ workspaceId: ws.id, userId: user.id }, { uploadId: "upload_huge_00000001", index: i, total: 220, data: big }, now.t.getTime());
    assert.equal(files.uploadsInProgress(), 0, "later pieces of a dropped upload are ignored");
    const tooBig = await files.handleFileDone({ workspaceId: ws.id, userId: user.id }, { uploadId: "upload_huge_00000001", name: "big.pdf", mime: "application/pdf", size: 20 * 1024 * 1024, total: 220, sha256: "a".repeat(64) }, now.t.getTime());
    assert.match(tooBig[0].text, /bigger than 20 MB/);
    // At most two uploads are held; unfinished ones go after 30 minutes.
    for (const id of ["upload_keep_00000001", "upload_keep_00000002", "upload_keep_00000003"]) files.handleFileChunk({ workspaceId: ws.id, userId: user.id }, { uploadId: id, index: 0, total: 2, data: "QUJD" }, now.t.getTime());
    assert.equal(files.uploadsInProgress(), 2);
    files.handleFileChunk({ workspaceId: ws.id, userId: user.id }, { uploadId: "upload_late_00000001", index: 0, total: 2, data: "QUJD" }, now.t.getTime() + 31 * 60 * 1000);
    assert.equal(files.uploadsInProgress(), 1);
    files.clearUploadsForTests();
  });

  await check("a reply too big for the cloud becomes a short plain line instead of failing", async () => {
    await prisma.shoppingListItem.deleteMany({ where: { workspaceId: ws.id } });
    for (let i = 0; i < 55; i += 1) await prisma.shoppingListItem.create({ data: { workspaceId: ws.id, name: `Item ${i} ${"y".repeat(300)}`, nameKey: `item ${i}` } });
    const [big] = await one("shopping");
    assert.deepEqual(big, { type: "shopping", ok: false, text: "This is too big to show on the phone. Open NEXUS on your PC to see it." });
    await prisma.shoppingListItem.deleteMany({ where: { workspaceId: ws.id } });
  });

  await check("the phone can do nothing else: unknown kinds are dropped without a reply or a command", async () => {
    const before = runs.length;
    await poll(item("settings", { text: "anything" }), item("invoice_delete", { invoiceId: "x" }), item("shop_remove", { itemId: "x" }));
    assert.deepEqual(pushed(), []);
    assert.equal(runs.length, before);
  });

  await check("unpair stops handling: the cloud is told, and later items are not pulled or run", async () => {
    cloudCalls.length = 0;
    assert.equal((await app.unpairApp(deps, ws.id)).state, "none");
    assert.deepEqual(cloudCalls.map((c) => c.route), ["app-unpair"]);
    assert.equal(await app.pairedAppLink(), null);
    const before = runs.length;
    assert.equal(await poll(item("chat", { text: "still there?" })), 0);
    assert.equal(cloudCalls.filter((c) => c.route === "inbox").length, 0);
    assert.equal(runs.length, before);
    // Even if an item arrives another way, it is not handled without a paired phone.
    assert.equal(await app.handleAppItem(deps, item("chat", { text: "hello" })), false);
    assert.deepEqual(pushed(), []);
  });

  await check("refusing the phone on the PC pairs nothing", async () => {
    await app.startAppPairing(deps, ws.id, user.id);
    pairState = { state: "confirm", phoneLabel: "Unknown phone", check: "0007" };
    assert.equal((await app.confirmAppPairing(deps, ws.id, user.id, false)).state, "none");
    assert.equal(await app.pairedAppLink(), null);
  });
} finally {
  tg.setTelegramChatDepsForTests(null);
  // The Second Brain keeps files under data/second-brain/<workspace id>; remove this run's.
  for (const id of [ws.id, other.id]) fs.rmSync(path.join(PROJECT, "data", "second-brain", id), { recursive: true, force: true });
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
