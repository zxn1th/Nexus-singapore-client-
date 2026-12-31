// Real migrations, agent and account resolution, HTTP adapters, task persistence
// and approval dispatch. All remote responses below are synthetic.
import { TEST_DB_URL } from "./lib/test-db.mjs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const dir = path.dirname(TEST_DB_URL.slice(5));
process.env.NEXUS_AI_SETTINGS_PATH = path.join(dir, "settings.json");
process.env.NEXUS_DATA_DIR = dir;
process.env.AI_PROVIDER = "gemini";
const { prisma } = await import("../lib/prisma.ts");
const { saveStoredSettings } = await import("../lib/ai/store.ts");
const { doWork, workBoard } = await import("../lib/nexus/customer-work/service.ts");
const { jobs } = await import("../lib/nexus/customer-work/jobs.ts");
const { channels, customerProduct } = await import("../lib/nexus/customer-work/products.ts");
const product = customerProduct();
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const { createBusinessWorkspace } = await import("../lib/workspaces/workspace.service.ts");
const { seedAgentDefinitions, getOperationalAgents, deployAgent, grantAgentEntitlement } = await import("../lib/workspaces/agent.service.ts");
const { approvalsSection } = await import("../lib/nexus/brief/sections.ts");
const { singaporeDate } = await import("../lib/nexus/brief/rules.ts");
const today = singaporeDate();
const writes = [], prompts = [], reads = [];
const original = globalThis.fetch;
let uncertain = false;
globalThis.fetch = async (url, init = {}) => {
  const { hostname, pathname } = new URL(url.url ?? url);
  if (hostname === "generativelanguage.googleapis.com" && pathname.endsWith(":generateContent")) {
    prompts.push(init.body);
    const text = init.body.includes("Content Studio") ? Array.from({ length: 7 }, (_, i) => (i + 1) + ". Example " + i).join("\n")
      : "Can we confirm the viewing time?";
    return Response.json({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] });
  }
  if (init.method === "POST") {
    writes.push({ hostname, pathname, body: JSON.parse(init.body) });
    if (uncertain) return Response.json({});
    if (hostname === "graph.facebook.com") return Response.json({ messages: [{ id: "wamid.fixture" }] });
    if (/\/(events|send|drafts)$/.test(pathname)) return Response.json({ id: "accepted" });
  } else {
    reads.push(pathname);
    if (pathname.endsWith("/files")) return Response.json({ files: [{ id: "file", name: "Viewing guide.pdf", mimeType: "application/pdf" }] });
    if (pathname.endsWith("/events")) return Response.json({ items: [{ id: "event", start: { dateTime: "2034-01-05T14:00:00Z" } }] });
    if (pathname.endsWith("/messages")) return Response.json({ messages: [{ id: "mail1" }] });
    if (pathname.endsWith("/messages/mail1")) return Response.json({ id: "mail1", snippet: "Prefer a morning slot" });
  }
  throw Error("Unexpected fixture request " + hostname + pathname);
};

try {
  for (const id of ["owner", "member"]) {
    await prisma.user.create({ data: { id, firebaseUid: id, email: id + "@synthetic.invalid",
      accessStatus: "ACTIVE", subscriptionStatus: "ACTIVE", subscriptionExpiresAt: new Date(Date.now() + 86400000) } });
  }
  await seedAgentDefinitions();
  const { id: workspaceId } = await createBusinessWorkspace("owner", { name: "Meridian Homes" });
  const actor = { userId: "owner", workspaceId };
  const other = { userId: "owner", workspaceId: (await createBusinessWorkspace("owner", { name: "Other Homes" })).id };
  await prisma.workspaceMember.create({ data: { workspaceId, userId: "member", role: "MEMBER" } });
  const member = { userId: "member", workspaceId };
  await assert.rejects(workBoard(member), e => e.status === 403);
  if (!(await getOperationalAgents(workspaceId)).some(a => a.agentKey === "general")) {
    await grantAgentEntitlement(workspaceId, "general", "owner");
    await deployAgent(workspaceId, "general", "owner");
  }
  saveStoredSettings(workspaceId, { apiKey: "AQ.fixture" + "X".repeat(43), provider: "gemini", model: "gemini-3.1-flash-lite" });
  await connectorRegistry.ensureDefinitions();
  const accounts = {};
  for (const [key, channel] of Object.entries(channels)) {
    const registered = connectorRegistry.getToolsForConnector(key).map(t => t.key);
    for (const name of channel.tools) assert.ok(registered.includes(name), key + "/" + name);
    accounts[key] = (await connectorService.saveConnection({ workspaceId, connectedByUserId: "owner",
      connectorKey: key, displayName: channel.label, expiresAt: new Date(Date.now() + 3600000), credentials: { accessToken: "fixture", phoneNumberId: "123456789" } })).id;
  }
  assert.equal((await workBoard(actor)).connected.length, 4);
  const create = async (job, contact = "buyer@synthetic.invalid", request = "Confirm the next viewing.") => {
    const cmd = { action: "create", id: randomUUID(), job, customer: "Priya", contact, request, dueOn: today };
    await doWork(actor, cmd);
    return cmd.id;
  };
  const get = id => prisma.customerTask.findUniqueOrThrow({ where: { id } });
  const command = async (id, action, fields = {}) => doWork(actor, { id, action, revision: (await get(id)).revision, ...fields });
  const id = await create("booking");
  await assert.rejects(doWork(other, { id, action: "prepare", revision: 1 }), e => e.statusCode === 409);
  await assert.rejects(doWork(member, { id, action: "resolve", revision: 1, decision: "No." }), e => e.status === 403);
  const section = await approvalsSection({ ...actor, date: today, now: new Date() });
  assert.match(JSON.stringify(section), /open tasks due/);
  assert.ok(!JSON.stringify(section).includes("Priya"));
  await command(id, "reschedule", { dueOn: "2034-01-05" });
  await assert.rejects(doWork(actor, { id, action: "prepare", revision: 1 }), e => e.statusCode === 409);
  const sources = [accounts.google_gmail, accounts.google_calendar, accounts.google_drive];
  const agents = await getOperationalAgents(workspaceId);
  const worker = agents.find(a => a.agentKey === "customer_reply_helper") || agents.find(a => a.agentKey === "general");
  const denied = await prisma.agentConnectorPermission.create({ data: { agentDeploymentId: worker.deploymentId,
    connectorConnectionId: sources[0], allowedToolKeys: "[]", status: "REVOKED" } });
  await assert.rejects(command(id, "prepare", { sources }), /Gmail could not be checked/);
  assert.equal(reads.length + prompts.length, 0);
  await prisma.agentConnectorPermission.delete({ where: { id: denied.id } });
  await command(id, "prepare", { sources });
  assert.match(prompts.at(-1), /Prefer a morning slot/);
  assert.match(prompts.at(-1), /Viewing guide.pdf/);
  assert.match(prompts.at(-1), /14:00:00/);
  assert.ok(!prompts.at(-1).includes("buyer@"));
  const queue = { connection: accounts.google_gmail, method: "gmail.send_message", text: "Tuesday morning?" };
  await command(id, "queue", queue);
  const approval = (await get(id)).actionId;
  assert.equal(writes.length, 0);
  await assert.rejects(command(id, "queue", queue), /existing approval/);
  await assert.rejects(command(id, "resolve", { decision: "Done" }), /existing approval/);
  const decide = id => pendingActions.approveAndExecute({ ...actor, id });
  const results = await Promise.allSettled([decide(approval), decide(approval)]);
  assert.equal(results.filter(r => r.status === "fulfilled" && r.value.status === "EXECUTED").length, 1, JSON.stringify(results));
  assert.equal(writes.length, 1);
  assert.match(Buffer.from(writes[0].body.raw, "base64url").toString(), /To: buyer@synthetic.invalid/);
  await assert.rejects(command(id, "queue", queue), /already accepted/);
  await command(id, "resolve", { decision: "Customer chose Tuesday" });
  assert.equal((await workBoard(actor, "Tuesday", 0, true)).count, 1);
  assert.equal((await workBoard(other)).count, 0);
  const { secondBrainStore } = await import("../lib/nexus/second-brain/store.ts");
  for (const [who, detail] of [[actor, "blue entrance gate"], [other, "different private building"]]) {
    const document = await secondBrainStore.ingestDocument({ ...who, title: "Priya viewing",
      sourceType: "FILE_UPLOAD", fileFormat: "txt", buffer: Buffer.from("Priya should use the " + detail + " for the next tour.") });
    assert.equal(document.status, "INDEXED");
  }
  const follow = await create("followup");
  await command(follow, "prepare", { documents: true });
  assert.match(prompts.at(-1), /blue entrance gate/);
  assert.ok(!prompts.at(-1).includes("different private building"));
  assert.match(prompts.at(-1), /Customer chose Tuesday/);
  const separate = await create("followup", "new@synthetic.invalid");
  await command(separate, "prepare");
  assert.ok(!prompts.at(-1).includes("Customer chose Tuesday"));
  assert.ok(!prompts.at(-1).includes("blue entrance gate"));
  console.log("PASS scoped assignment, due brief, account permissions, three read adapters, edited Gmail delivery, double approval and customer recall");
  const draft = { ...queue, method: "gmail.create_draft" };
  await command(follow, "queue", draft);
  const expired = (await get(follow)).actionId;
  await prisma.pendingAction.update({ where: { id: expired }, data: { expiresAt: new Date(0) } });
  await command(follow, "queue", draft);
  await assert.rejects(decide(expired));
  assert.equal((await decide((await get(follow)).actionId)).status, "EXECUTED");
  const hold = { connection: accounts.google_calendar, method: "calendar.create_event", text: "Viewing", start: new Date(Date.now()+86400000).toISOString() };
  await command(separate, "queue", hold);
  assert.equal((await decide((await get(separate)).actionId)).status, "EXECUTED");
  assert.equal(writes.at(-1).body.attendees?.length || 0, 0);
  for (uncertain of [false, true]) {
    const wa = await create("reception", "+6599999999");
    await command(wa, "prepare");
    await command(wa, "queue", { method: "whatsapp.send_message", connection: accounts.whatsapp_business, text: "May I confirm?" });
    const ref = (await get(wa)).actionId;
    const view = await decide(ref);
    assert.equal(view.status, uncertain ? "REVIEW_REQUIRED" : "EXECUTED", JSON.stringify(view));
    assert.equal(writes.at(-1).body.to, "6599999999");
    await assert.rejects(decide(ref));
    if (uncertain) {
      await assert.rejects(command(wa, "prepare"), /approval/);
      await pendingActions.reconcile({ ...actor, id: ref, outcome: "EXECUTED" });
    }
    await command(wa, "resolve", { decision: "Receipt checked" });
  }
  assert.equal(writes.length, 5);
  console.log("PASS expired approval replacement, Gmail draft, calendar hold, WhatsApp acceptance and unknown receipt reconciliation");
  await prisma.invoice.create({ data: { workspaceId, number: "TEST", customerName: "Priya", total: 12.34, dueOn: today, issuedOn: today, itemsJson: "[]" } });
  assert.equal(Object.keys(jobs).length, 20);
  for (const [job, [name, , mode]] of Object.entries(jobs)) {
    const task = await create(job);
    await command(task, "prepare", job === "cash" ? { opening: 1, costs: 10 } : {});
    const record = await get(task);
    assert.equal(record.product, product.profile);
    if (job === "cash") {
      assert.equal(record.draft.split("\n").length, 17);
      assert.match(record.draft, /12\.34  10\.00  3\.34/);
      assert.match(record.draft, /-116\.66  Shortfall/);
    } else {
      assert.ok(prompts.at(-1).includes(name));
      for (const part of [product.brand, product.assistant, product.responsibility]) {
        assert.ok(prompts.at(-1).includes(part), product.profile + " missing " + part + " in " + name);
      }
      assert.ok(record.draft);
    }
    if (mode === "internal") await assert.rejects(command(task, "queue", queue), /Internal work/);
  }
  assert.equal(writes.length, 5);
  console.log("PASS 20 task dispatches, internal send restrictions and 13 weekly cash balances for", product.profile);
  const { createHmac, randomBytes } = await import("node:crypto");
  const { POST, GET } = await import("../app/api/customer-inbox/route.ts");
  const { draftInbound } = await import("../lib/nexus/customer-work/inbox.ts");
  const secret = randomBytes(32).toString("hex"), verify = randomBytes(32).toString("hex");
  const origin = "https://local.synthetic.invalid/api/customer-inbox";
  delete process.env.NEXUS_HOSTED;
  assert.equal(GET(new Request(origin)).status, 404);
  Object.assign(process.env, { NEXUS_HOSTED: "1", NEXUS_WA_DRAFTS: "off", NEXUS_WA_WORKSPACE: workspaceId,
    NEXUS_WA_ACCOUNT: "12345", NEXUS_WA_PHONE: "123456789", NEXUS_WA_SECRET: secret, NEXUS_WA_VERIFY: verify });
  assert.equal(GET(new Request(origin)).status, 403);
  assert.equal(await GET(new Request(origin + "?hub.mode=subscribe&hub.challenge=9182&hub.verify_token=" + verify)).text(), "9182");
  const inbound = async (phone, signing = secret) => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "12345", changes: [
      { field: "messages", value: { metadata: { phone_number_id: phone }, messages: [
        { type: "text", from: "6588888888", id: "wamid.ask", text: { body: "Is the apartment available on Tuesday?" } },
        { type: "image", from: "6588888888", id: "wamid.file" },
      ] } },
    ] }] });
    const signature = "sha256=" + createHmac("sha256", signing).update(body).digest("hex");
    return (await POST(new Request(origin, { method: "POST", headers: { "x-hub-signature-256": signature }, body }))).status;
  };
  assert.equal(await inbound("123456789", "wrong"), 403);
  assert.equal(await inbound("123456780"), 403);
  assert.equal(await inbound("123456789"), 200);
  assert.equal(await inbound("123456789"), 200);
  const inbox = await workBoard(actor, "Is the apartment");
  assert.equal(inbox.count, 1);
  assert.equal(inbox.items[0].contact, "+6588888888");
  assert.equal(await draftInbound(), 0);
  process.env.NEXUS_WA_DRAFTS = "on";
  const start = prompts.length;
  await Promise.all([draftInbound(), draftInbound()]);
  const received = await get(inbox.items[0].id);
  assert.ok(received.draft);
  assert.equal(received.actionId, null);
  assert.equal(await inbound("123456789"), 200);
  assert.equal(await draftInbound(), 0);
  assert.equal(prompts.length, start + 1);
  assert.equal(writes.length, 5);
  console.log("PASS verified WhatsApp intake, wrong account rejection, retry deduplication, opt-in auto-drafting without delivery");
} finally {
  globalThis.fetch = original;
  await prisma.$disconnect();
}
