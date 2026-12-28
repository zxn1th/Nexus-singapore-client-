// Uses only a throwaway database and a loopback MCP server.
import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";

const { prisma } = await import("../lib/prisma.ts");
const { zodToToolDefinition } = await import("../lib/ai/tools/types.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");
const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
const { createConnectorNexusTool } = await import("../lib/nexus/connectors/bridge/tool-bridge.ts");
const token = "synthetic-mcp-token";
const toolName = "echo_text";
const inputSchema = { type: "object", properties: { text: { type: "string" } }, required: ["text"] };
const requests = [];
let mode = "modern";
let redirectRequests = 0;
let serverError;

const server = createServer(async (request, response) => {
  try {
    const json = (payload, status = 200) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (request.url === "/redirected") {
      redirectRequests++;
      return response.end();
    }
    assert.equal(request.url, "/mcp");
    if (request.headers.authorization !== `Bearer ${token}`) return json({}, 401);
    if (mode === "redirect") {
      response.writeHead(307, { Location: "/redirected" });
      return response.end();
    }
    if (request.method === "DELETE") {
      assert.equal(request.headers["mcp-session-id"], "synthetic-session");
      requests.push("close-session");
      response.writeHead(204);
      return response.end();
    }
    assert.equal(request.method, "POST");
    assert.equal(request.headers.accept, "application/json, text/event-stream");
    const parts = [];
    for await (const chunk of request) parts.push(chunk);
    const { method, id, params } = JSON.parse(Buffer.concat(parts));
    requests.push(method);
    const result = (data) => ({ jsonrpc: "2.0", id, result: data });
    if (mode === "modern") {
      assert.equal(request.headers["mcp-protocol-version"], "2026-07-28");
      assert.equal(request.headers["mcp-method"], method);
      assert.equal(params._meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28");
      if (method === "tools/call") assert.equal(request.headers["mcp-name"], toolName);
    }
    if (method === "server/discover") {
      if (mode === "modern") {
        return json(result({ capabilities: { tools: {} } }));
      }
      return json({ jsonrpc: "2.0", id, error: { code: -32600, message: "Initialize first." } }, 400);
    }
    if (method === "initialize") {
      response.setHeader("Mcp-Session-Id", "synthetic-session");
      return json(result({ protocolVersion: "2025-11-25", capabilities: { tools: {} } }));
    }
    if (mode === "legacy") {
      assert.equal(request.headers["mcp-session-id"], "synthetic-session");
      assert.equal(request.headers["mcp-protocol-version"], "2025-11-25");
    }
    if (method === "notifications/initialized") {
      response.writeHead(202);
      return response.end();
    }
    if (method === "tools/list") {
      const payload = result({ tools: [{ name: toolName, description: "Echo a string", inputSchema }] });
      if (mode === "modern") return json(payload);
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(": connected\r\n\r\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}\r\n\r\n");
      return response.end(`data: ${JSON.stringify(payload)}\r\n\r\n`);
    }
    assert.equal(method, "tools/call");
    assert.equal(params.name, toolName);
    assert.deepEqual(params.arguments, { text: "Hello, MCP" });
    return json(result({ content: [{ type: "text", text: `${params.arguments.text} ${token}` }] }));
  } catch (error) {
    serverError = error;
    response.writeHead(500);
    response.end();
  }
});

server.listen(0, "127.0.0.1");
await once(server, "listening");
const endpoint = `http://127.0.0.1:${server.address().port}/mcp`;
const credentials = { accessToken: token };
const config = { endpoint };

try {
  delete process.env.NEXUS_MCP_LOCAL_ENDPOINT;
  const adapter = connectorRegistry.get("mcp_server");
  assert(adapter, "Registry advertises the working MCP connector");
  assert.equal((await adapter.testConnection(credentials, config)).success, false);
  assert.equal(requests.length, 0);

  process.env.NEXUS_MCP_LOCAL_ENDPOINT = endpoint;
  for (const invalid of [`${endpoint}/other`, `${endpoint}?token=example`, "https://127.0.0.1/mcp"]) {
    assert.equal((await adapter.testConnection(credentials, { endpoint: invalid })).success, false);
  }
  assert.equal((await adapter.testConnection({ accessToken: "incorrect" }, config)).status, "REAUTH_REQUIRED");
  mode = "redirect";
  assert.equal((await adapter.testConnection(credentials, config)).success, false);
  assert.equal(redirectRequests, 0);
  mode = "modern";

  const testResult = await adapter.testConnection(credentials, config);
  assert.equal(testResult.success, true, testResult.error);
  assert.equal(testResult.accountIdentifier, endpoint);
  assert.deepEqual(requests.splice(0), ["server/discover", "tools/list"]);
  console.log("ok - MCP resolves only the opted-in local endpoint, verifies bearer auth, and never follows redirects");

  mode = "legacy";
  assert.equal((await adapter.testConnection(credentials, config)).success, true);
  assert.deepEqual(requests.splice(0), ["server/discover", "initialize", "notifications/initialized", "tools/list", "close-session"]);
  console.log("ok - MCP reads legacy SSE and closes the initialized session");

  const userId = "mcp-test-user";
  const workspaceId = "mcp-test-workspace";
  const deploymentId = "mcp-test-agent";
  await prisma.user.create({ data: { id: userId, firebaseUid: userId, email: "mcp@nexus.test" } });
  await prisma.workspace.create({ data: { id: workspaceId, name: "Test workspace", slug: workspaceId, type: "PERSONAL", ownerId: userId } });
  const agent = await prisma.agentDefinition.create({
    data: {
      key: "mcp-test-agent", name: "MCP Fixture Agent", shortDescription: "MCP fixture",
      longDescription: "Exercises MCP permissions.", category: "PERSONAL", workspaceType: "PERSONAL",
    },
  });
  const entitlement = await prisma.agentEntitlement.create({
    data: { workspaceId, agentDefinitionId: agent.id, status: "ACTIVE" },
  });
  await prisma.agentDeployment.create({
    data: { id: deploymentId, workspaceId, agentDefinitionId: agent.id, entitlementId: entitlement.id, deployedById: userId },
  });
  await connectorRegistry.ensureDefinitions();
  const connection = await connectorService.saveConnection({
    workspaceId, connectedByUserId: userId, connectorKey: adapter.key, displayName: "Echo fixture",
    accountIdentifier: testResult.accountIdentifier, credentials, metadata: config,
  });
  assert(!connection.encryptedCredentialData.includes(token));
  assert(!connection.metadata.includes(token));

  const ctx = { workspaceId, userId, agentDeploymentId: deploymentId };
  const [list, call] = adapter.listTools().map((definition) => createConnectorNexusTool(adapter.key, definition));
  const modelTool = zodToToolDefinition(call.key, call.description, call.inputSchema);
  assert.equal(modelTool.parameters.properties.arguments.type, "object");
  assert(!(await connectorService.getPermittedToolsForAgent(ctx)).some((tool) => tool.connectorKey === adapter.key));
  await assert.rejects(list.execute(ctx, {}), /does not have access/);
  const execute = (toolKey, input, extra = {}) => connectorService.executeTool({
    ...ctx, connectionId: connection.id, toolKey, input, ...extra,
  });
  assert.equal((await execute(list.key, {})).error.code, "AGENT_NOT_GRANTED");
  assert.equal(requests.length, 0);

  const grant = (allowedToolKeys) => connectorService.setAgentPermissions({
    workspaceId, agentDeploymentId: deploymentId, connectorConnectionId: connection.id, allowedToolKeys,
  });
  await grant([list.key]);
  assert.equal((await list.execute(ctx, {})).tools[0].name, toolName);
  await assert.rejects(call.execute(ctx, { name: toolName, arguments: { text: "Hello, MCP" } }), /does not have access/);
  assert.deepEqual(requests.splice(0), ["server/discover", "initialize", "notifications/initialized", "tools/list", "close-session"]);
  console.log("ok - Only explicitly granted MCP tools are exposed to an agent");
  await grant([list.key, call.key]);

  mode = "modern";
  const input = { name: toolName, arguments: { text: "Hello, MCP" } };
  const queued = await call.execute(ctx, { ...input, __nexus_approved: true, unrelated: "not a tool argument" });
  assert.equal(queued.status, "APPROVAL_REQUIRED");
  assert.equal(requests.length, 0);
  assert.equal(queued.preparedPayload.input.__nexus_approved, undefined);
  const pending = await prisma.pendingAction.findUniqueOrThrow({ where: { id: queued.preparedPayload.pendingActionId } });
  assert.deepEqual(JSON.parse(pending.inputJson), { ...input, account: endpoint });

  const approved = await pendingActions.approveAndExecute({ id: pending.id, workspaceId, userId });
  assert.equal(approved.status, "EXECUTED", approved.errorMessage);
  assert.equal(approved.result.content[0].text, "Hello, MCP [redacted]");
  await assert.rejects(pendingActions.approveAndExecute({ id: pending.id, workspaceId, userId }), /already decided/);
  assert.deepEqual(requests.splice(0), ["server/discover", "tools/list", "tools/call"]);
  console.log("ok - A remote MCP call runs only after approval, once, and redacts an echoed credential");

  const revoked = await execute(call.key, input);
  await grant([list.key]);
  const blocked = await pendingActions.approveAndExecute({ id: revoked.data.pendingActionId, workspaceId, userId });
  assert.equal(blocked.status, "FAILED");
  assert.equal(requests.length, 0);
  console.log("ok - Removing an agent’s grant blocks pending MCP requests");

  await grant([list.key, call.key]);
  const stale = await execute(call.key, input);
  await prisma.connectorConnection.update({
    where: { id: connection.id },
    data: { lastVerifiedAt: new Date(Date.now() + 1_000) },
  });
  const reconnected = await pendingActions.approveAndExecute({ id: stale.data.pendingActionId, workspaceId, userId });
  assert.equal(reconnected.status, "FAILED");
  assert.equal(requests.length, 0);
  console.log("ok - Reconnecting a server requires new approval for previously queued calls");
} finally {
  server.close();
  await once(server, "close");
  await prisma.$disconnect();
  if (serverError) throw serverError;
}
