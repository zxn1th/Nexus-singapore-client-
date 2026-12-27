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

  await check("expired actions cannot be approved and show as expired", async () => {
    const result = await exec("test.send", { to: "z@example.com", text: "Late" });
    await prisma.pendingAction.update({ where: { id: result.data.pendingActionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await assert.rejects(pendingActions.approveAndExecute({ id: result.data.pendingActionId, workspaceId, userId }), /expired/);
    const listed = await pendingActions.list(workspaceId);
    assert.equal(listed.find((a) => a.id === result.data.pendingActionId).status, "EXPIRED");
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
