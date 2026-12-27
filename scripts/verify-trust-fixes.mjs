// Regression checks for the trust audit fixes (research/nexus-next/trust-audit.md):
// hub workspace scoping, no canned AI text in the shipped app, HUD approvals on the real
// PendingAction queue, the retired in-memory gateway routes, delete/issue approvals, the
// travel FX label, connection health, agent permissions and audit rows. Creates its own
// throwaway database and calls no external service (provider HTTP is stubbed):
//   npm run test:trust
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-trust-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_AI_SETTINGS_PATH = path.join(TMP, "no-settings.json");
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "trust-test-key-0123456789abcdef0123456789abcd";
for (const key of ["AI_PROVIDER", "NEXUS_ALLOW_DETERMINISTIC", "NVIDIA_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"]) {
  delete process.env[key];
}

const { prisma } = await import("../lib/prisma.ts");
const ai = await import("../lib/ai/connection.service.ts");
const { getAIProvider, resetAIProvider } = await import("../lib/ai/registry.ts");
const { testAIConnection } = await import("../lib/ai/store.ts");
const { universalProviderRegistry } = await import("../lib/ai/universal-registry.ts");
const { routeCommand } = await import("../lib/nexus/router/service.ts");
const { buildIntegrationHub } = await import("../lib/nexus/gateway/hub.ts");
const { gatewayRegistry } = await import("../lib/nexus/gateway/registry.ts");
const { approvalEngine } = await import("../lib/nexus/gateway/approvals.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const { toolRequiresApproval } = await import("../lib/nexus/connectors/approval-policy.ts");
const { GitHubConnector } = await import("../lib/nexus/connectors/adapters/github/github.connector.ts");
const { GoogleCalendarConnector } = await import("../lib/nexus/connectors/adapters/google/calendar.connector.ts");
const { createToolActivityHooks } = await import("../lib/nexus/orchestration/tool-activity.ts");
const approvalClient = await import("../lib/nexus/pending-approval-client.ts");
const travel = await import("../lib/nexus/workflows/travel-workflow.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const { connectionHealth } = await import("../lib/nexus/connectors/connection-health.ts");
const { toolExecutor } = await import("../lib/ai/tools/executor.ts");
const { toolRegistry } = await import("../lib/ai/tools/registry.ts");
const { gatewayAuditService } = await import("../lib/nexus/gateway/audit.ts");
const { z } = await import("zod");
const executeRoute = await import("../app/api/nexus/gateway/execute/route.ts");
const approvalsRoute = await import("../app/api/nexus/gateway/approvals/route.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

async function withNodeEnv(value, fn) {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = value;
  try {
    return await fn();
  } finally {
    process.env.NODE_ENV = before;
  }
}

const ollamaRunning = await new Promise((resolve) => {
  const socket = net.connect(11434, "127.0.0.1");
  socket.once("connect", () => (socket.destroy(), resolve(true)));
  socket.once("error", () => resolve(false));
});

const RUN = `trust_${Date.now()}`;
async function activeUser(suffix) {
  // A desktop owner, as desktop/lib/db.js createLocalAdmin makes one.
  return prisma.user.create({
    data: {
      id: `${RUN}_${suffix}`,
      firebaseUid: `fb_${RUN}_${suffix}`,
      email: `${RUN}_${suffix}@nexus.test`,
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionPlan: "ENTERPRISE",
      subscriptionStartedAt: new Date(),
      subscriptionExpiresAt: new Date("2099-12-31T00:00:00Z"),
    },
  });
}
const owner = await activeUser("owner");
const outsider = await activeUser("outsider");
const workspaceId = `${RUN}_ws`;
await prisma.workspace.create({ data: { id: workspaceId, name: workspaceId, slug: workspaceId, type: "PERSONAL", ownerId: owner.id } });
await prisma.workspaceMember.create({ data: { workspaceId, userId: owner.id, role: "OWNER" } });
const calendarDef = await prisma.connectorDefinition.create({
  data: { key: "google_calendar", name: "Google Calendar", description: "test", category: "PRODUCTIVITY", authType: "OAUTH2" },
});
const connection = await prisma.connectorConnection.create({
  data: {
    workspaceId,
    connectorDefinitionId: calendarDef.id,
    connectedByUserId: owner.id,
    displayName: "Google Calendar",
    accountIdentifier: "owner-private@example.com",
    encryptedCredentialData: "not-a-real-credential",
  },
});

const realFetch = globalThis.fetch;
const cwd = process.cwd();

// Gmail connections with stored (encrypted) test tokens, an admin who approves, and a deployed agent.
const approver = await activeUser("approver");
await prisma.user.update({ where: { id: approver.id }, data: { displayName: "Ada Approver" } });
await prisma.workspaceMember.create({ data: { workspaceId, userId: approver.id, role: "ADMIN" } });
await prisma.connectorDefinition.create({
  data: { key: "google_gmail", name: "Gmail", description: "test", category: "COMMUNICATION", authType: "OAUTH2" },
});
const farFuture = new Date(Date.now() + 30 * 24 * 3600 * 1000);
async function gmailConnection(account, expiresAt = farFuture) {
  return connectorService.saveConnection({
    workspaceId,
    connectorKey: "google_gmail",
    connectedByUserId: owner.id,
    displayName: "Gmail",
    credentials: { accessToken: `test-token-${account}` },
    accountIdentifier: `${account}@example.com`,
    expiresAt,
  });
}
const agentDef = await prisma.agentDefinition.create({
  data: { key: `${RUN}_agent`, name: "Test Agent", shortDescription: "t", longDescription: "t", category: "BUSINESS", workspaceType: "BOTH" },
});
const entitlement = await prisma.agentEntitlement.create({ data: { workspaceId, agentDefinitionId: agentDef.id, status: "ACTIVE" } });
const deployment = await prisma.agentDeployment.create({
  data: { workspaceId, agentDefinitionId: agentDef.id, entitlementId: entitlement.id, deployedById: owner.id },
});
const sendInput = { to: "client@example.com", subject: "Quote", bodyText: "Hello" };
function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method || "GET" });
    return handler(String(url), init);
  };
  return calls;
}
const jsonResponse = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

try {
  // Item 6: the hub leaked other workspaces' connection status and account emails.
  await check("the Integration Hub only shows a workspace's connections to its members", async () => {
    await assert.rejects(buildIntegrationHub(outsider.id, workspaceId), (err) => err.status === 403);
    const hub = await buildIntegrationHub(owner.id, workspaceId);
    const calendar = hub.integrations.find((i) => i.key === "google_calendar");
    assert.equal(calendar.accountIdentifier, "owner-private@example.com", "members still see their own connection");
    const anonymous = await buildIntegrationHub(outsider.id, null);
    assert.ok(anonymous.integrations.every((i) => i.accountIdentifier === null), "no workspace, no connection data");
  });

  // Item 1: no path may answer a user with the template engine in the shipped app.
  await check("a stray AI_PROVIDER=deterministic is ignored in the shipped app", async () => {
    process.env.AI_PROVIDER = "deterministic";
    try {
      const dev = await withNodeEnv("development", () => ai.connectionService.resolveActiveProvider(workspaceId, { userId: owner.id }));
      assert.equal(dev.providerType, "DETERMINISTIC", "tests can still force the template engine");
      await withNodeEnv("production", async () => {
        if (ollamaRunning) {
          const runtime = await ai.connectionService.resolveActiveProvider(workspaceId, { userId: owner.id });
          assert.notEqual(runtime.providerType, "DETERMINISTIC");
        } else {
          await assert.rejects(ai.connectionService.resolveActiveProvider(workspaceId, { userId: owner.id }), (err) => ai.isAiNotConfigured(err));
        }
      });
    } finally {
      delete process.env.AI_PROVIDER;
    }
  });

  await check("getAIProvider never hands out the template engine in the shipped app", async () => {
    resetAIProvider();
    const dev = await withNodeEnv("development", () => getAIProvider(workspaceId));
    assert.equal(dev.name, "deterministic");
    await withNodeEnv("production", async () => {
      const provider = getAIProvider(workspaceId);
      assert.notEqual(provider.name, "deterministic");
      await assert.rejects(provider.generate([{ role: "user", content: "hi" }]), (err) => ai.isAiNotConfigured(err));
      await assert.rejects(provider.generateStructured([{ role: "user", content: "hi" }], {}), (err) => ai.isAiNotConfigured(err));
    });
  });

  await check("a failed routing call falls back to the keyword router, not the template engine, in the shipped app", async () => {
    const originalResolve = ai.connectionService.resolveActiveProvider;
    const originalDeterministic = universalProviderRegistry.getDeterministicAdapter;
    let templateCalls = 0;
    ai.connectionService.resolveActiveProvider = async () => ({
      adapter: { generate: async () => { throw new Error("simulated provider timeout"); } },
      config: {},
      model: "test-model",
    });
    universalProviderRegistry.getDeterministicAdapter = function (...args) {
      templateCalls += 1;
      return originalDeterministic.apply(this, args);
    };
    const input = {
      userId: owner.id,
      workspaceId,
      contextType: "WORKSPACE",
      command: "research bakery trends in Singapore",
      eligibleAgents: [{ deploymentId: "dep_general", agentKey: "general", name: "General", category: "GENERAL", role: "General", capabilities: [] }],
    };
    const origWarn = console.warn;
    const origError = console.error;
    console.warn = () => {};
    console.error = () => {};
    try {
      const plan = await withNodeEnv("production", () => routeCommand(input));
      assert.equal(templateCalls, 0, "the template engine is not used in production");
      assert.deepEqual(plan.selectedAgentDeploymentIds, ["dep_general"]);
      await withNodeEnv("development", () => routeCommand(input));
      assert.equal(templateCalls, 1, "development keeps the template engine stand-in");
    } finally {
      console.warn = origWarn;
      console.error = origError;
      ai.connectionService.resolveActiveProvider = originalResolve;
      universalProviderRegistry.getDeterministicAdapter = originalDeterministic;
    }
  });

  await check("Test Connection with no key reports failure, not a green tick", async () => {
    const noKey = await testAIConnection({ provider: "auto", model: "" });
    assert.equal(noKey.success, false);
    assert.match(noKey.error, /No key entered/);
    const template = await withNodeEnv("production", () => testAIConnection({ provider: "deterministic", model: "" }));
    assert.equal(template.success, false, "the template engine is not a connected AI");
    assert.match(template.error, /No key entered/);
  });

  // Item 3: HUD Approve / Cancel went to the in-memory gateway with the command id and 404'd.
  await check("a queued connector action reaches the HUD with its PendingAction id", () => {
    const events = [];
    const hooks = createToolActivityHooks({
      emit: (type, extra) => events.push({ type, ...extra }),
      commandId: "cmd_1",
      agentDeploymentId: "dep_1",
      agentKey: "general",
      agentName: "General",
    });
    hooks.onToolsResolved(["calendar.delete_event"]);
    hooks.onToolEvent({
      type: "tool.completed",
      toolKey: "calendar.delete_event",
      toolCallId: "call_1",
      // The shape the tool bridge returns for APPROVAL_REQUIRED.
      data: {
        status: "APPROVAL_REQUIRED",
        message: { pendingActionId: "pa_123", summary: "Delete Calendar Event (eventId: e1)" },
        preparedPayload: { pendingActionId: "pa_123", toolKey: "calendar.delete_event", input: { eventId: "e1" } },
      },
    });
    const requested = events.find((e) => e.type === "approval.requested");
    assert.ok(requested, "approval.requested is streamed");
    assert.equal(requested.ticket.pendingActionId, "pa_123");
    assert.equal(requested.ticket.summary, "Delete Calendar Event (eventId: e1)");
  });

  await check("HUD Cancel posts REJECT to the PendingAction API and the action can no longer be approved", async () => {
    const action = await pendingActions.create({
      workspaceId,
      userId: owner.id,
      connectionId: connection.id,
      connectorKey: "google_calendar",
      tool: new GoogleCalendarConnector().listTools().find((t) => t.key === "calendar.delete_event"),
      input: { eventId: "evt_1" },
    });
    let sent = null;
    // Stand-in for POST /api/workspaces/:id/approvals/:actionId, which calls pendingActions.reject.
    const fakeFetch = async (url, init) => {
      sent = { url, init };
      const { decision } = JSON.parse(init.body);
      assert.equal(decision, "REJECT");
      const decided = await pendingActions.reject({ id: action.id, workspaceId, userId: owner.id });
      return new Response(JSON.stringify({ action: decided }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const decided = await approvalClient.decidePendingAction({ workspaceId, pendingActionId: action.id, decision: "REJECT" }, fakeFetch);
    assert.equal(sent.url, `/api/workspaces/${workspaceId}/approvals/${action.id}`);
    assert.equal(sent.init.method, "POST");
    assert.equal(decided.status, "REJECTED");
    assert.equal(approvalClient.describeDecidedAction(decided).message, "Cancelled. Nothing was sent or changed.");
    const row = await prisma.pendingAction.findUnique({ where: { id: action.id } });
    assert.equal(row.status, "REJECTED");
    await assert.rejects(pendingActions.approveAndExecute({ id: action.id, workspaceId, userId: owner.id }), (err) => err.statusCode === 409);
  });

  await check("no UI still calls the retired gateway approvals or a made-up resolve route", () => {
    for (const file of ["FloatingExecutionHUD.tsx", "NexusBotExecutionPanel.tsx", "NexusMultiFloatingWorkspace.tsx"]) {
      const source = fs.readFileSync(path.join(cwd, "components", "nexus", file), "utf8");
      assert.doesNotMatch(source, /api\/nexus\/gateway\/(approvals|execute)|api\/nexus\/approvals\/resolve/, file);
      assert.match(source, /decidePendingAction/, `${file} uses the PendingAction API`);
    }
    const store = fs.readFileSync(path.join(cwd, "lib", "nexus", "store.ts"), "utf8");
    assert.doesNotMatch(store, /ticketId: event\.commandId/, "the command id is never passed off as an approval id");
  });

  // Item 4: the in-memory gateway's execute / approvals routes are retired.
  await check("the in-memory gateway execute and approvals routes answer 410 Gone", async () => {
    for (const res of [await executeRoute.POST(), await approvalsRoute.GET(), await approvalsRoute.POST()]) {
      assert.equal(res.status, 410);
      const body = await res.json();
      assert.equal(body.code, "GONE");
      assert.match(body.error, /retired/);
    }
  });

  // Item 5: deletes and GitHub issues wait for approval.
  await check("calendar delete_event and github.create_issue need approval", () => {
    const calendarCaps = gatewayRegistry.list().find((i) => i.key === "google_calendar").capabilities;
    const deleteCap = calendarCaps.find((c) => c.action === "delete_event");
    assert.equal(deleteCap.riskLevel, "LEVEL_2_EXTERNAL_COMMUNICATION");
    assert.equal(approvalEngine.requiresApproval(deleteCap.riskLevel), true);
    const calendarTool = new GoogleCalendarConnector().listTools().find((t) => t.key === "calendar.delete_event");
    assert.equal(toolRequiresApproval(calendarTool, { eventId: "e1" }), true);
    const issueTool = new GitHubConnector().listTools().find((t) => t.key === "github.create_issue");
    assert.equal(toolRequiresApproval(issueTool, { owner: "o", repo: "r", title: "t", body: "b" }), true);
  });

  // Item 7: a fallback FX figure was labelled as a live rate.
  await check("the travel itinerary never calls the fallback FX figure live", async () => {
    process.chdir(TMP); // the workflow writes its artifact under ./data/artifacts
    const quiet = console.warn;
    console.warn = () => {};
    try {
      globalThis.fetch = async () => { throw new Error("network down"); };
      const offline = await travel.executeTravelPlanningWorkflow();
      assert.match(offline.content, /indicative rate \(live rate unavailable\)/);
      assert.doesNotMatch(offline.content, /Live NEXUS FX Telemetry/);
      assert.doesNotMatch(offline.summary, /live rate\./);
      assert.match(offline.summary, /indicative rate \(live rate unavailable\)/);
      assert.equal(offline.verification.metricsCalculated.eurToSgdRateSource, "indicative");

      globalThis.fetch = async (url) => {
        if (String(url).includes("frankfurter")) {
          return new Response(JSON.stringify({ amount: 1, base: "EUR", date: "2026-11-04", rates: { SGD: 1.52 } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error("network down");
      };
      const live = await travel.executeTravelPlanningWorkflow();
      assert.match(live.content, /1 EUR ≈ 1\.52 SGD \(Live NEXUS FX Telemetry\)/, "a real lookup is used and labelled live");
      assert.equal(live.verification.metricsCalculated.eurToSgdRateSource, "live");
    } finally {
      console.warn = quiet;
      globalThis.fetch = realFetch;
      process.chdir(cwd);
    }
  });
  // Item 8: provider auth errors now show on the connection, in plain words.
  await check("a revoked token marks the connection 'Reconnect needed' with a plain message", async () => {
    const conn = await gmailConnection("revoked");
    stubFetch(() => jsonResponse({ error: { message: "Invalid Credentials" } }, 401));
    const result = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.search_messages", input: { query: "x" } });
    assert.equal(result.success, false);
    assert.equal(result.error.code, "AUTH_EXPIRED");
    assert.equal(result.error.message, "Gmail needs you to reconnect: the login expired.");
    const row = await prisma.connectorConnection.findUnique({ where: { id: conn.id } });
    assert.equal(row.status, "REAUTH_REQUIRED");
    assert.equal(row.lastErrorMessage, "Gmail needs you to reconnect: the login expired.");
    assert.equal(connectionHealth(row.status, row.lastErrorCode).label, "Reconnect needed");
    const blocked = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.search_messages", input: { query: "x" } });
    assert.equal(blocked.error.code, "CONNECTION_NOT_ACTIVE");
    assert.equal(blocked.error.message, "Gmail needs you to reconnect: the login expired.", "the next call says the same plain thing");
  });

  await check("a removed scope marks the connection 'Permission removed'", async () => {
    const conn = await gmailConnection("scope");
    stubFetch(() => jsonResponse({}, 403));
    const result = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.list_labels", input: {} });
    assert.equal(result.error.code, "PERMISSION_DENIED");
    const row = await prisma.connectorConnection.findUnique({ where: { id: conn.id } });
    assert.equal(row.status, "PERMISSION_REVOKED");
    assert.equal(row.lastErrorMessage, "Gmail needs you to reconnect: a permission NEXUS uses was removed.");
    assert.equal(connectionHealth(row.status, row.lastErrorCode).label, "Permission removed");
  });

  await check("a rate limit shows 'Busy, try later', never 'reconnect', and a success restores Connected", async () => {
    const conn = await gmailConnection("busy");
    stubFetch(() => jsonResponse({}, 429, { "retry-after": "30" }));
    const limited = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.list_labels", input: {} });
    assert.equal(limited.error.code, "RATE_LIMITED");
    let row = await prisma.connectorConnection.findUnique({ where: { id: conn.id } });
    assert.equal(row.status, "CONNECTED", "a rate limit does not take the connection offline");
    const health = connectionHealth(row.status, row.lastErrorCode);
    assert.equal(health.label, "Busy, try later");
    assert.equal(health.needsReconnect, false);
    assert.equal(connectionHealth("RATE_LIMITED").label, "Busy, try later");

    stubFetch(() => jsonResponse({ labels: [{ id: "INBOX" }] }));
    const ok = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.list_labels", input: {} });
    assert.equal(ok.success, true, "calls keep running while busy");
    row = await prisma.connectorConnection.findUnique({ where: { id: conn.id } });
    assert.equal(row.status, "CONNECTED");
    assert.equal(row.lastErrorCode, null);
    assert.equal(row.lastErrorMessage, null);
    assert.equal(connectionHealth(row.status, row.lastErrorCode).label, "Connected");
    assert.ok(row.lastSuccessfulAt);
  });

  await check("the Integration Hub gives each connection state its own label", async () => {
    const states = [
      [{ status: "CONNECTED", lastErrorCode: null }, "OPERATIONAL", "Connected"],
      [{ status: "CONNECTED", lastErrorCode: "RATE_LIMITED" }, "RATE_LIMITED", "Busy, try later"],
      [{ status: "REAUTH_REQUIRED", lastErrorCode: "AUTH_EXPIRED" }, "RECONNECT_REQUIRED", "Reconnect needed"],
      [{ status: "PERMISSION_REVOKED", lastErrorCode: "PERMISSION_DENIED" }, "PERMISSION_REVOKED", "Permission removed"],
      [{ status: "ERROR", lastErrorCode: "ERROR" }, "UNAVAILABLE", "Error"],
    ];
    for (const [data, healthStatus, label] of states) {
      await prisma.connectorConnection.update({ where: { id: connection.id }, data });
      const calendar = (await buildIntegrationHub(owner.id, workspaceId)).integrations.find((i) => i.key === "google_calendar");
      assert.equal(calendar.healthStatus, healthStatus, data.status);
      assert.equal(calendar.healthLabel, label, data.status);
    }
    await prisma.connectorConnection.update({ where: { id: connection.id }, data: { status: "CONNECTED", lastErrorCode: null } });
  });

  await check("a failed token refresh stops the call instead of using the stale token", async () => {
    const conn = await gmailConnection("stale", new Date(Date.now() - 60 * 1000)); // expired, and no refresh token
    const calls = stubFetch(() => jsonResponse({ labels: [] }));
    const result = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.list_labels", input: {} });
    assert.equal(result.success, false);
    assert.equal(result.error.code, "REAUTH_REQUIRED");
    assert.equal(result.error.message, "Gmail needs you to reconnect: the login expired.");
    assert.equal(calls.length, 0, "Gmail was never called with the stale token");
    const row = await prisma.connectorConnection.findUnique({ where: { id: conn.id } });
    assert.equal(row.status, "REAUTH_REQUIRED");
    assert.equal(row.lastErrorCode, "REFRESH_FAILED");
    assert.equal(row.lastErrorMessage, "Gmail needs you to reconnect: the login expired.");
  });

  // Item 4: an agent deployment with no permission row may not send or write externally on its own.
  await check("an agent with no permission row cannot run a SEND tool on its own; the user's command still gets the approval gate", async () => {
    const conn = await gmailConnection("agent");
    const calls = stubFetch(() => jsonResponse({ labels: [] }));
    const before = await prisma.pendingAction.count();
    for (const toolKey of ["gmail.send_message", "gmail.create_draft"]) {
      const denied = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, agentDeploymentId: deployment.id, toolKey, input: sendInput });
      assert.equal(denied.success, false, toolKey);
      assert.equal(denied.error.code, "AGENT_NOT_GRANTED", toolKey);
      assert.match(denied.error.message, /Connections > Permissions/);
    }
    assert.equal(await prisma.pendingAction.count(), before, "nothing was queued for the user to approve");
    assert.equal(calls.length, 0, "Gmail was not called");
    const read = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, agentDeploymentId: deployment.id, toolKey: "gmail.list_labels", input: {} });
    assert.equal(read.success, true, "read-only tools still work without a row");

    // The same agent running the user's own command: the send waits for approval, as before.
    const command = await prisma.nexusCommand.create({ data: { userId: owner.id, workspaceId, input: "email the client the quote" } });
    const queued = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, agentDeploymentId: deployment.id, toolKey: "gmail.send_message", input: sendInput, commandId: command.id });
    assert.equal(queued.status, "APPROVAL_REQUIRED");
    // Another user's command id does not count as this user's command.
    const foreign = await connectorService.executeTool({ workspaceId, userId: approver.id, connectionId: conn.id, agentDeploymentId: deployment.id, toolKey: "gmail.send_message", input: sendInput, commandId: command.id });
    assert.equal(foreign.error.code, "AGENT_NOT_GRANTED");
    // No agent at all (the user acting directly): approval gate, unchanged.
    const direct = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.send_message", input: sendInput });
    assert.equal(direct.status, "APPROVAL_REQUIRED");
    // A granted agent still has to wait for approval to send.
    await connectorService.setAgentPermissions({ workspaceId, agentDeploymentId: deployment.id, connectorConnectionId: conn.id, allowedToolKeys: ["gmail.send_message"] });
    const granted = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, agentDeploymentId: deployment.id, toolKey: "gmail.send_message", input: sendInput });
    assert.equal(granted.status, "APPROVAL_REQUIRED");
    assert.equal(await prisma.pendingAction.count(), before + 3);
    assert.equal(calls.length, 1, "only the read call reached Gmail");
  });

  await check("ToolExecutor enforces each tool's requiredPermissions", async () => {
    let ran = 0;
    const tool = (key, requiredPermissions) => ({
      key,
      name: key,
      description: "test",
      riskLevel: "LOW",
      requiredPermissions,
      inputSchema: z.object({}),
      async execute() {
        ran += 1;
        return { ok: true };
      },
    });
    toolRegistry.register(tool("trust_test.destructive", ["DESTRUCTIVE"]));
    toolRegistry.register(tool("trust_test.write_memory", ["WRITE_MEMORY"]));
    const ctx = { userId: owner.id, workspaceId };
    const call = (name) => ({ id: `tc_${name}`, name, arguments: {} });

    const destructive = await toolExecutor.executeTool(call("trust_test.destructive"), ctx);
    assert.equal(destructive.success, false);
    assert.equal(destructive.error.code, "PERMISSION_NOT_GRANTED");
    const explicit = await toolExecutor.executeTool(call("trust_test.destructive"), ctx, { grantedPermissions: ["DESTRUCTIVE"] });
    assert.equal(explicit.success, true, "an explicit grant lets it run");

    const anonymous = await toolExecutor.executeTool(call("trust_test.write_memory"), { userId: "anonymous", workspaceId });
    assert.equal(anonymous.error.code, "PERMISSION_NOT_GRANTED", "no signed-in user, no writes");
    const signedIn = await toolExecutor.executeTool(call("trust_test.write_memory"), ctx);
    assert.equal(signedIn.success, true);
    assert.equal(ran, 2, "denied tools never ran");
    const denialRow = await prisma.toolExecution.findFirst({ where: { toolKey: "trust_test.destructive", status: "PERMISSION_DENIED" } });
    assert.equal(denialRow.errorCode, "PERMISSION_NOT_GRANTED");
    assert.equal(denialRow.actorUserId, owner.id);
  });

  // Item 6: who asked, who approved, which approval, and one id across the command's rows.
  await check("audit rows carry actor, approver, approvedActionId and a shared correlation id", async () => {
    const conn = await gmailConnection("audit");
    const command = await prisma.nexusCommand.create({ data: { userId: owner.id, workspaceId, input: "send the quote" } });
    stubFetch((url) => (url.endsWith("/messages/send") ? jsonResponse({ id: "msg_1", threadId: "th_1" }) : jsonResponse({}, 404)));
    const queued = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.send_message", input: sendInput, commandId: command.id });
    const actionId = queued.data.pendingActionId;
    const executed = await pendingActions.approveAndExecute({ id: actionId, workspaceId, userId: approver.id });
    assert.equal(executed.status, "EXECUTED");

    const rows = await prisma.toolExecution.findMany({ where: { approvedActionId: actionId } });
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, r]));
    assert.deepEqual(Object.keys(byStatus).sort(), ["APPROVAL_REQUIRED", "APPROVED", "COMPLETED"]);
    assert.ok(rows.every((r) => r.correlationId === command.id), "every row shares the NexusCommand id");
    assert.equal(byStatus.APPROVAL_REQUIRED.actorUserId, owner.id, "the requester queued it");
    assert.equal(byStatus.APPROVED.actorUserId, approver.id, "the decision row names the approver");
    assert.equal(byStatus.APPROVED.approvedByUserId, approver.id);
    assert.equal(byStatus.COMPLETED.approvedByUserId, approver.id, "the run records who approved it");
    assert.equal(byStatus.COMPLETED.actorUserId, approver.id);

    const rejectedQueue = await connectorService.executeTool({ workspaceId, userId: owner.id, connectionId: conn.id, toolKey: "gmail.send_message", input: { ...sendInput, subject: "Other" } });
    const rejectedId = rejectedQueue.data.pendingActionId;
    await pendingActions.reject({ id: rejectedId, workspaceId, userId: approver.id });
    const rejectedRows = await prisma.toolExecution.findMany({ where: { approvedActionId: rejectedId } });
    assert.deepEqual(rejectedRows.map((r) => r.status).sort(), ["APPROVAL_REQUIRED", "REJECTED"], "a rejection is a decision, and nothing ran");
    assert.ok(rejectedRows.every((r) => r.correlationId === rejectedId), "without a command the PendingAction id correlates");

    const logs = await gatewayAuditService.listRecent(workspaceId, 200);
    const runLog = logs.find((l) => l.id === byStatus.COMPLETED.id);
    assert.equal(runLog.resultStatus, "SUCCESS");
    assert.equal(runLog.userName, "Ada Approver");
    assert.equal(runLog.approvedBy, "Ada Approver");
    assert.equal(runLog.approvedActionId, actionId);
    assert.equal(runLog.correlationId, command.id);
    const queuedLog = logs.find((l) => l.id === byStatus.APPROVAL_REQUIRED.id);
    assert.equal(queuedLog.userName, owner.email, "the requester's own name, not a placeholder");
    const decisionLog = logs.find((l) => l.id === byStatus.APPROVED.id);
    assert.equal(decisionLog.resultStatus, "APPROVED", "the approval is logged as a decision, not as the action's success");
    assert.equal(decisionLog.approvalStatus, "APPROVED");
    const rejectionLog = logs.find((l) => l.approvedActionId === rejectedId && l.resultStatus === "REJECTED");
    assert.ok(rejectionLog, "the rejection is logged as REJECTED, not FAILED");
    assert.ok(logs.every((l) => l.userName !== "Authorized User"));
    for (const file of ["index.ts", "audit.ts"]) {
      const source = fs.readFileSync(path.join(cwd, "lib", "nexus", "gateway", file), "utf8");
      assert.doesNotMatch(source, /"Authorized User"/, `gateway ${file} no longer hardcodes the user name`);
    }
  });
} finally {
  globalThis.fetch = realFetch;
  process.chdir(cwd);
  await prisma.$disconnect();
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${passed} checks passed`);
