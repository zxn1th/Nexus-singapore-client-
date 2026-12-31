// Checks the persisted approval queue for connector actions (send, post, reply,
// delete, pay). Uses a fake adapter, so no external service is called.
// Run against a throwaway database:
//   (scripts/lib/test-db.mjs makes and migrates it)
//   npm run test:approvals
import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { z } from "zod";

process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "approvals-test-key-0123456789abcdef0123456789";

const { prisma } = await import("../lib/prisma.ts");
const { encryptSecret } = await import("../lib/ai/crypto.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const { stripInternalKeys, toolRequiresApproval } = await import("../lib/nexus/connectors/approval-policy.ts");
const { pickConnection } = await import("../lib/nexus/connectors/bridge/pick-connection.ts");

const RUN = `appr_${Date.now()}`;
const calls = [];

const fakeAdapter = {
  key: `test_sender_${RUN}`,
  name: "Test Sender",
  category: "COMMUNICATION",
  authType: "API_KEY",
  status: "ACTIVE",
  description: "Fake connector for approval tests",
  async testConnection() {
    return { success: true, status: "CONNECTED", latencyMs: 0 };
  },
  listTools() {
    return [
      { key: "test.send", name: "Send Test Message", description: "send", actionClass: "SEND_EXTERNAL", riskLevel: "HIGH", requiredScopes: [], inputSchema: z.object({ to: z.string(), text: z.string() }) },
      {
        key: "test.write",
        name: "Write Test Note",
        description: "write",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: [],
        inputSchema: z.object({ title: z.string(), attendees: z.array(z.string()).optional() }),
        approvalWhen: (input) => Array.isArray(input.attendees) && input.attendees.length > 0,
      },
      { key: "test.self_gated", name: "Self Gated", description: "adapter gates itself", actionClass: "WRITE_EXTERNAL", riskLevel: "LOW", requiredScopes: [], inputSchema: z.object({ title: z.string() }) },
    ];
  },
  async executeTool(toolKey, _context, input) {
    calls.push({ toolKey, input });
    if (toolKey === "test.self_gated" && !input.__nexus_approved) {
      return { success: false, status: "APPROVAL_REQUIRED", data: { preparedSummary: `Create "${input.title}"` }, fetchedAt: new Date().toISOString(), isLive: true };
    }
    return { success: true, status: "SUCCESS", data: { delivered: true, echo: input }, fetchedAt: new Date().toISOString(), isLive: true };
  },
};
connectorRegistry.register(fakeAdapter);

const userId = `usr_${RUN}`;
const workspaceId = `ws_${RUN}`;
const otherWorkspaceId = `ws_other_${RUN}`;
await prisma.user.create({ data: { id: userId, firebaseUid: `fb_${RUN}`, email: `${RUN}@nexus.test` } });
for (const id of [workspaceId, otherWorkspaceId]) {
  await prisma.workspace.create({ data: { id, name: id, slug: id, type: "PERSONAL", ownerId: userId } });
}
const definition = await prisma.connectorDefinition.create({
  data: { key: fakeAdapter.key, name: "Test Sender", description: "test", category: "COMMUNICATION", authType: "API_KEY", status: "ACTIVE" },
});
const connection = await prisma.connectorConnection.create({
  data: {
    workspaceId,
    connectorDefinitionId: definition.id,
    connectedByUserId: userId,
    displayName: "Test account",
    encryptedCredentialData: encryptSecret(JSON.stringify({ apiKey: "test" })),
  },
});

const exec = (toolKey, input, extra = {}) =>
  connectorService.executeTool({ workspaceId, userId, connectionId: connection.id, toolKey, input, ...extra });

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

try {
  await check("policy: sends, deletes, payments and high risk need approval; drafts do not", async () => {
    const tools = Object.fromEntries(fakeAdapter.listTools().map((t) => [t.key, t]));
    assert.equal(toolRequiresApproval(tools["test.send"], {}), true);
    assert.equal(toolRequiresApproval(tools["test.write"], { title: "x" }), false);
    assert.equal(toolRequiresApproval(tools["test.write"], { title: "x", attendees: ["a@b.c"] }), true);
    assert.equal(toolRequiresApproval(undefined, {}), true, "unknown tools fail closed");
    assert.deepEqual(stripInternalKeys({ a: 1, __nexus_approved: true, __nexus_x: 2 }), { a: 1 });
  });

  let queued;
  await check("a send is queued, not run, even when the caller claims it is approved", async () => {
    const result = await exec("test.send", { to: "client@example.com", text: "Hello", __nexus_approved: true });
    assert.equal(result.status, "APPROVAL_REQUIRED");
    assert.equal(calls.length, 0, "adapter never called");
    queued = await prisma.pendingAction.findUnique({ where: { id: result.data.pendingActionId } });
    assert.equal(queued.status, "PENDING");
    assert.deepEqual(JSON.parse(queued.inputJson), { to: "client@example.com", text: "Hello" }, "stored input has no internal keys");
  });

  await check("a write without attendees runs straight away; with attendees it is queued", async () => {
    const ok = await exec("test.write", { title: "Follow up" });
    assert.equal(ok.success, true);
    assert.equal(calls.length, 1);
    const gated = await exec("test.write", { title: "Meeting", attendees: ["a@b.c"] });
    assert.equal(gated.status, "APPROVAL_REQUIRED");
    assert.equal(calls.length, 1);
  });

  await check("an adapter that gates itself also lands in the queue with its own summary", async () => {
    const result = await exec("test.self_gated", { title: "Task" });
    assert.equal(result.status, "APPROVAL_REQUIRED");
    const row = await prisma.pendingAction.findUnique({ where: { id: result.data.pendingActionId } });
    assert.equal(row.summary, 'Create "Task"');
  });

  await check("approving runs the stored input exactly once, with the approval flag set by NEXUS", async () => {
    const before = calls.length;
    const done = await pendingActions.approveAndExecute({ id: queued.id, workspaceId, userId });
    assert.equal(done.status, "EXECUTED");
    assert.equal(calls.length, before + 1);
    assert.deepEqual(calls.at(-1), { toolKey: "test.send", input: { to: "client@example.com", text: "Hello", __nexus_approved: true } });
    await assert.rejects(pendingActions.approveAndExecute({ id: queued.id, workspaceId, userId }), /no longer waiting/);
    assert.equal(calls.length, before + 1, "second approval did not run it again");
  });

  await check("approvals are scoped to the workspace", async () => {
    const result = await exec("test.send", { to: "x@example.com", text: "Hi" });
    await assert.rejects(
      pendingActions.approveAndExecute({ id: result.data.pendingActionId, workspaceId: otherWorkspaceId, userId }),
      /no longer waiting/
    );
    const rejected = await pendingActions.reject({ id: result.data.pendingActionId, workspaceId, userId });
    assert.equal(rejected.status, "REJECTED");
  });

  await check("a forged approval id cannot run a different tool", async () => {
    const result = await exec("test.send", { to: "y@example.com", text: "Hi" });
    await prisma.pendingAction.update({ where: { id: result.data.pendingActionId }, data: { status: "APPROVED" } });
    const before = calls.length;
    const forged = await exec("test.write", { title: "other" }, { approvedActionId: result.data.pendingActionId });
    assert.equal(forged.error.code, "APPROVAL_INVALID");
    assert.equal(calls.length, before);
  });

  await check("scheduled approvals bind the actor, command, deployment and exact input, and dispatch once", async () => {
    const input = { to: "approved@example.com", text: "Only this text" };
    const result = await exec("test.send", input);
    const id = result.data.pendingActionId;
    await prisma.pendingAction.update({ where: { id }, data: { status: "APPROVED", decidedByUserId: userId, decidedAt: new Date() } });
    const before = calls.length;
    for (const extra of [{ input: { ...input, text: "Changed" } }, { userId: "different" }, { agentDeploymentId: "other" }, { commandId: "other" }]) {
      const denied = await exec("test.send", input, { approvedActionId: id, ...extra });
      assert.equal(denied.error.code, "APPROVAL_INVALID");
    }
    assert.equal(calls.length, before);
    const attempts = await Promise.all([1, 2].map(() => exec("test.send", input, { approvedActionId: id })));
    assert.equal(attempts.filter(a => a.success).length, 1);
    assert.equal(calls.length, before + 1);
  });

  await check("transport errors and missing receipts require review without replay", async () => {
    const original = fakeAdapter.executeTool;
    try {
      for (const code of ["TIMEOUT", "NETWORK_ERROR", "PUBLISH_UNCONFIRMED", "OUTCOME_UNKNOWN", "PERMISSION_DENIED"]) {
        const result = await exec("test.send", { to: "fixture@example.com", text: "Once" });
        let sends = 0;
        fakeAdapter.executeTool = async () => {
          sends++;
          return { success: false, status: "FAILED", error: { code, message: "Fixture" } };
        };
        const actor = { id: result.data.pendingActionId, workspaceId, userId };
        const action = await pendingActions.approveAndExecute(actor);
        assert.equal(action.status, code === "PERMISSION_DENIED" ? "FAILED" : "REVIEW_REQUIRED");
        if (action.status === "REVIEW_REQUIRED") {
          assert.equal(action.executedAt, null);
          assert.match(action.errorMessage, /Do not send it again/);
        }
        await assert.rejects(pendingActions.approveAndExecute(actor), /no longer waiting/);
        assert.equal(sends, 1);
      }
    } finally {
      fakeAdapter.executeTool = original;
      await prisma.connectorConnection.update({ where: { id: connection.id }, data: { status: "CONNECTED" } });
    }
  });

  await check("a changed Duffel fare stops booking before the order call", async () => {
    const { DuffelFlightsConnector } = await import("../lib/nexus/connectors/adapters/duffel/duffel.connector.ts");
    const duffel = new DuffelFlightsConnector();
    connectorRegistry.register(duffel);
    const definition = await prisma.connectorDefinition.upsert({
      where: { key: "duffel" }, update: {},
      create: { key: "duffel", name: "Duffel", description: "Test", category: "TRAVEL", authType: "API_KEY", status: "ACTIVE" },
    });
    const flights = await prisma.connectorConnection.create({ data: {
      workspaceId, connectedByUserId: userId, displayName: "Test airline", connectorDefinitionId: definition.id,
      encryptedCredentialData: encryptSecret(JSON.stringify({ apiKey: "duffel_test_fixture" })),
    } });
    const original = globalThis.fetch;
    const orders = [];
    const offer = { id: "off_fixture", total_amount: "72.50", total_currency: "SGD",
      live_mode: false, passengers: [{ id: "passenger" }], expires_at: new Date(Date.now() + 3600000).toISOString() };
    globalThis.fetch = async (url, options) => {
      if (String(url).endsWith("/air/orders")) {
        orders.push(JSON.parse(options.body).data);
        return Response.json({ data: { id: "ord_fixture", total_amount: offer.total_amount, total_currency: "SGD", live_mode: false } });
      }
      assert.ok(String(url).endsWith("/air/offers/off_fixture"));
      return Response.json({ data: offer });
    };
    const input = {
      offerId: offer.id, fare: { amount: "1" },
      passengers: [{ givenName: "Test", familyName: "Traveller", bornOn: "1990-01-01", gender: "f", title: "ms", email: "test@example.org", phoneNumber: "+6500000000" }],
    };
    try {
      const queue = () => exec("duffel.book_flight", input, { connectionId: flights.id });
      const approve = queued => pendingActions.approveAndExecute({ id: queued.data.pendingActionId, workspaceId, userId });
      const queued = await queue();
      assert.match(queued.data.summary, /72.50 SGD/);
      assert.equal(queued.preparedPayload.input.fare.amount, "72.50");
      offer.total_amount = "80.00";
      assert.equal((await approve(queued)).status, "FAILED");
      assert.equal(orders.length, 0);
      assert.equal((await approve(await queue())).status, "EXECUTED");
      assert.deepEqual(orders.map(order => order.payments[0].amount), ["80.00"]);
      offer.expires_at = new Date(Date.now() - 1000).toISOString();
      assert.equal((await queue()).error.code, "PREPARATION_FAILED");
    } finally {
      globalThis.fetch = original;
    }
  });

  await check("connector writes never replay and response limits cover the entire body", async () => {
    const { connectorFetch } = await import("../lib/nexus/connectors/core/http-client.ts");
    const saved = globalThis.fetch;
    try {
      let attempts = 0;
      globalThis.fetch = async () => { attempts++; return new Response(null, { status: 503 }); };
      for (const method of ["post", "PATCH", "PUT", "DELETE"]) {
        await assert.rejects(connectorFetch("https://fixture.test", { method }), { code: "OUTCOME_UNKNOWN" });
      }
      assert.equal(attempts, 4);
      globalThis.fetch = async () => new Response("123456");
      await assert.rejects(connectorFetch("https://fixture.test", { maxSizeBytes: 5 }), { code: "RESPONSE_TOO_LARGE" });
      assert.equal(await (await connectorFetch("https://fixture.test", { maxSizeBytes: 6 })).text(), "123456");
      let cancelled = false;
      globalThis.fetch = async () => new Response(new ReadableStream({ cancel() { cancelled = true; } }));
      await assert.rejects(connectorFetch("https://fixture.test", { timeoutMs: 20 }), { code: "TIMEOUT" });
      assert.equal(cancelled, true);
      const abort = new AbortController();
      abort.abort();
      await assert.rejects(connectorFetch("https://fixture.test", { signal: abort.signal }), { name: "AbortError" });
    } finally {
      globalThis.fetch = saved;
    }
  });

  await check("messaging and record creation require a provider receipt", async () => {
    const saved = globalThis.fetch;
    const cases = [
      ["google_gmail", "gmail.send_message", { to: "test@example.org", subject: "Fixture", bodyText: "Example" }, { id: "msg" }],
      ["google_calendar", "calendar.create_event", { summary: "Test", startDateTime: "2027-01-11T12:00:00Z", endDateTime: "2027-01-11T13:00:00Z" }, { id: "event" }],
      ["whatsapp_business", "whatsapp.send_message", { to: "000", text: "Test" }, { messages: [{ id: "message" }] }],
      ["whatsapp_business", "whatsapp.send_template", { to: "000", templateName: "test" }, { messages: [{ id: "message" }] }],
      ["telegram", "telegram.send_message", { chatId: "1", text: "Test" }, { ok: true, result: { message_id: 42 } }],
      ["slack", "slack.post_message", { channelId: "channel", text: "test" }, { ok: true, channel: "channel", ts: "42" }],
      ["twilio", "twilio.send_sms", { from: "000", to: "001", body: "Test" }, { sid: "message" }],
      ["github", "github.create_issue", { owner: "test", repo: "test", title: "Issue" }, { number: 1 }],
      ["notion", "notion.create_page", { title: "Example", parentDatabaseId: "parent" }, { id: "page" }],
      ["hubspot", "hubspot.create_note", { noteContent: "Note" }, { id: "note" }],
    ];
    const context = { userId, workspaceId, connectionId: connection.id, credentials: {
      accessToken: "fixture", apiKey: "fixture", authToken: "fixture", phoneNumberId: "1",
    } };
    try {
      for (const [key, tool, input, receipt] of cases) {
        const run = () => connectorRegistry.get(key).executeTool(tool, context, { ...input, __nexus_approved: true });
        globalThis.fetch = async () => Response.json({ ok: true });
        assert.equal((await run()).error?.code, "OUTCOME_UNKNOWN", tool);
        globalThis.fetch = async () => Response.json(receipt);
        assert.equal((await run()).success, true, tool);
      }
    } finally {
      globalThis.fetch = saved;
    }
  });

  await check("expired actions cannot be approved and show as expired", async () => {
    const result = await exec("test.send", { to: "z@example.com", text: "Late" });
    await prisma.pendingAction.update({ where: { id: result.data.pendingActionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await assert.rejects(pendingActions.approveAndExecute({ id: result.data.pendingActionId, workspaceId, userId }), /expired/);
    const listed = await pendingActions.list(workspaceId);
    assert.equal(listed.find((a) => a.id === result.data.pendingActionId).status, "EXPIRED");
  });

  await check("a crash after a send requires review and cannot cause replay", async () => {
    const before = calls.length;
    const result = await exec("test.send", { to: "review@example.com", text: "Only once" });
    const id = result.data.pendingActionId;
    const actor = { id, workspaceId, userId };
    await prisma.$executeRawUnsafe(`CREATE TRIGGER simulateCrash BEFORE UPDATE OF status ON PendingAction
      WHEN NEW.status='EXECUTED' BEGIN SELECT RAISE(ABORT, 'simulate interruption'); END`);
    try {
      await assert.rejects(pendingActions.approveAndExecute(actor));
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER simulateCrash");
    }
    assert.equal(calls.length, before + 1);
    assert.equal((await pendingActions.list(workspaceId)).find(a => a.id === id).status, "EXECUTING");
    await prisma.pendingAction.update({ where: { id }, data: { decidedAt: new Date(Date.now() - 720000) } });
    assert.equal((await pendingActions.list(workspaceId)).find(a => a.id === id).status, "REVIEW_REQUIRED");
    await assert.rejects(pendingActions.approveAndExecute(actor), /no longer waiting/);
    await assert.rejects(pendingActions.reconcile({ ...actor, workspaceId: otherWorkspaceId, outcome: "FAILED" }), /awaiting review/);
    const confirmed = await pendingActions.reconcile({ ...actor, outcome: "EXECUTED" });
    assert.equal(confirmed.status, "EXECUTED");
    assert.equal(confirmed.result.reviewedByUserId, userId);
    await assert.rejects(pendingActions.reconcile({ ...actor, outcome: "FAILED" }), /awaiting review/);
    assert.equal(calls.length, before + 1);
  });

  await check("a stale legacy claim can be closed as failed while scheduled approvals stay intact", async () => {
    const before = calls.length;
    const ids = [];
    for (const text of ["Interrupted", "Scheduled"]) {
      const result = await exec("test.send", { to: "review@example.com", text });
      const id = result.data.pendingActionId;
      await prisma.pendingAction.update({ where: { id }, data: { status: "APPROVED", decidedAt: new Date(Date.now() - 720000) } });
      ids.push(id);
    }
    const post = await prisma.scheduledPost.create({ data: {
      workspaceId, slotId: "approval-slot", account: "test", date: "2027-01-08", time: "10:00",
      runAt: new Date(Date.now() + 86400000), status: "APPROVED", pendingActionId: ids[1],
    } });
    try {
      const actions = await pendingActions.list(workspaceId);
      assert.equal(actions.find(a => a.id === ids[0]).status, "REVIEW_REQUIRED");
      assert.equal(actions.find(a => a.id === ids[1]).status, "APPROVED");
      const reviewed = await pendingActions.reconcile({ id: ids[0], workspaceId, userId, outcome: "FAILED" });
      assert.equal(reviewed.status, "FAILED");
      assert.equal(calls.length, before);
    } finally {
      await prisma.scheduledPost.delete({ where: { id: post.id } });
    }
  });

  await check("unknown tools fail with TOOL_NOT_FOUND instead of running", async () => {
    const result = await exec("test.nope", {});
    assert.equal(result.error.code, "TOOL_NOT_FOUND");
  });

  await check("account picking: named account, ambiguity and single-account fallback", async () => {
    const conns = [
      { id: "c1", displayName: "Instagram", accountIdentifier: "@karthik" },
      { id: "c2", displayName: "Instagram", accountIdentifier: "@nexus.ai.os" },
    ];
    const opts = { connectorName: "Instagram", requiresAccountChoice: true };
    assert.equal(pickConnection(conns, "nexus.ai.os", opts).id, "c2");
    assert.equal(pickConnection(conns, "@KARTHIK", opts).id, "c1");
    assert.throws(() => pickConnection(conns, undefined, opts), /Ask the user which account/);
    assert.throws(() => pickConnection(conns, "someone", opts), /No single Instagram account/);
    assert.equal(pickConnection(conns, undefined, { ...opts, requiresAccountChoice: false }).id, "c1");
    assert.equal(pickConnection([conns[1]], undefined, opts).id, "c2");
  });
} finally {
  await prisma.pendingAction.deleteMany({ where: { workspaceId: { in: [workspaceId, otherWorkspaceId] } } });
  await prisma.toolExecution.deleteMany({ where: { workspaceId: { in: [workspaceId, otherWorkspaceId] } } });
  await prisma.connectorConnection.deleteMany({ where: { workspaceId } });
  await prisma.connectorDefinition.deleteMany({ where: { key: fakeAdapter.key } });
  await prisma.workspace.deleteMany({ where: { id: { in: [workspaceId, otherWorkspaceId] } } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
