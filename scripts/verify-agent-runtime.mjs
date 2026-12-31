// Full catalogue contract test. Uses a real loopback HTTP adapter and SQLite tool
// audit writes. Model replies and public social sources are fixtures, never cloud calls.
import { TEST_DB_URL } from "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";

const tmp = path.dirname(TEST_DB_URL.slice(5));
process.env.NEXUS_AI_SETTINGS_PATH = path.join(tmp, "settings.json");
process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE = "legacy";
process.env.NODE_ENV = "production";
for (const key of ["AI_PROVIDER", "NEXUS_ALLOW_DETERMINISTIC", "NVIDIA_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY"]) {
  delete process.env[key];
}

const { prisma } = await import("../lib/prisma.ts");
const { connectionService } = await import("../lib/ai/connection.service.ts");
const { universalProviderRegistry } = await import("../lib/ai/universal-registry.ts");
const { nexusBotRegistry } = await import("../lib/nexus/nexusbot/index.ts");
const { runAgent } = await import("../lib/nexus/execution/agent-runner.ts");
const { resolveRunPolicy } = await import("../lib/nexus/execution/run-policy.ts");
const { toolRegistry } = await import("../lib/ai/tools/registry.ts");
const { agentReachService } = await import("../lib/nexus/social/agent-reach/agent-reach-service.ts");
const { artifactPath } = await import("../lib/nexus/artifact-store.ts");
const { OFFICIAL_AGENT_CATALOGUE, MODERN_AGENT_CATALOGUE, NEXUSBOT_AGENT_CATALOGUE } = await import("../lib/workspaces/agent-catalog.data.ts");
const { AGENT_TEST_CONFIGS } = await import("../lib/workspaces/agent-test-queries.data.ts");
const catalogue = [...OFFICIAL_AGENT_CATALOGUE, ...MODERN_AGENT_CATALOGUE, ...NEXUSBOT_AGENT_CATALOGUE];

const requests = [];
let reply;
let ollamaModels = [];
const server = createServer(async (req, res) => {
  const send = (body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.url === "/api/tags") return send({ models: ollamaModels });
  let text = "";
  for await (const chunk of req) text += chunk;
  try {
    const body = JSON.parse(text);
    requests.push(body);
    if (req.url === "/api/chat") return send({ message: { role: "assistant", content: "Ollama fixture reply" }, done: true });
    if (req.url !== "/v1/chat/completions") return send({}, 404);
    const message = reply(body);
    send({ choices: [{ message: { role: "assistant", ...message }, finish_reason: message.tool_calls ? "tool_calls" : "stop" }] });
  } catch (error) {
    send({ error: error.message }, 400);
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  assert.equal(new URL(url).origin, origin, "Only the isolated provider is available");
  return realFetch(url, { ...init, redirect: "error" });
};
const previousDirectory = process.cwd();
const previousResearch = agentReachService.executeResearch;
const call = (name, args) => ({
  content: null,
  tool_calls: [{ id: "fixture-call", type: "function", function: { name, arguments: JSON.stringify(args) } }],
});
try {
  process.chdir(tmp);
  const user = await prisma.user.create({ data: {
    firebaseUid: "provider-fixture", email: "provider@nexus.test", accessStatus: "ACTIVE",
    trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 3600000),
  } });
  const ws = await prisma.workspace.create({ data: { name: "Runtime", slug: "runtime", type: "BUSINESS", ownerId: user.id } });
  await prisma.tradePackSettings.create({ data: { workspaceId: ws.id, packKey: "property_agent", enabled: true } });
  const ctx = { userId: user.id, workspaceId: ws.id };
  const profile = {
    workspaceId: ws.id, workspaceName: ws.name, workspaceType: ws.type,
    region: "Singapore", timezone: "Asia/Singapore", locale: "en-SG", currency: "SGD",
  };
  const invoke = (key, task, extra) => runAgent({
    deploymentId: "dep-" + key, agentKey: key, agentName: nexusBotRegistry.get(key)?.name || key,
    capabilities: [], roleDescription: "Fixture role", userId: user.id, workspaceContext: profile,
    userCommand: task, configuration: { temperature: 0, enableMemoryMesh: false, autonomousBoundary: "draft_only" },
    ...extra,
  });
  assert.equal(universalProviderRegistry.getAdapter("CUSTOM").type, "OPENAI_COMPATIBLE");
  for (const key of ["DETERMINISTIC", "INVALID"]) {
    assert.throws(() => universalProviderRegistry.getAdapter(key), { code: "AI_NOT_CONFIGURED" });
  }
  await connectionService.saveConnection(ws.id, user.id, {
    name: "Loopback", providerType: "CUSTOM", baseUrl: origin + "/v1", defaultModel: "fixture", isDefault: true,
  });
  assert.deepEqual(catalogue.map((a) => a.key).sort(), nexusBotRegistry.listAgents().map((a) => a.id).sort());
  assert.equal(nexusBotRegistry.get("unregistered-social-role"), undefined);
  assert.equal(nexusBotRegistry.has("unregistered-social-role"), false);

  const allowed = resolveRunPolicy(ctx, toolRegistry.listAll().map((tool) => tool.key), {
    enableMemoryMesh: false, autonomousBoundary: "draft_only",
  });
  assert(allowed.toolKeys.includes("calculator"));
  assert(!allowed.toolKeys.some((key) => key.includes("memory") || key.startsWith("second_brain.")));
  assert(allowed.grantedPermissions.every((permission) => permission.startsWith("READ_")));

  agentReachService.executeResearch = async (query) => ({
    query, retrievedAt: new Date().toISOString(), timeWindow: "Past 7 days",
    activeChannels: [], limitedChannels: [], sources: [], topics: [], summary: "", limitations: ["Offline fixture"],
  });

  let modelRuns = 0;
  let toolRuns = 0;
  let socialRuns = 0;
  for (const agent of catalogue) {
    const key = agent.key;
    const social = ["nexus-social-media", "social_media"].includes(key);
    const task = social ? "Create a 7-day publishing calendar for travel as a CSV spreadsheet"
      : AGENT_TEST_CONFIGS[key]?.testActions[0].prompt ?? "Describe a draft for " + agent.shortDescription;
    const marker = "Fixture response for " + key;
    const before = requests.length;
    const events = [];
    reply = ({ tools, messages }) => {
      const names = tools?.map((t) => t.function.name) ?? [];
      if (messages.at(-1).role !== "tool") {
        if (names.includes("calculator")) return call("calculator", { expression: "15 * 3" });
        if (names.includes("get_current_datetime")) return call("get_current_datetime", { timezone: "Invalid/Zone" });
      }
      return { content: marker };
    };
    const result = await invoke(key, task, { onToolEvent: (e) => events.push(e) });
    assert.equal(result.status, "COMPLETED", key + ": " + result.content);
    if (social) {
      socialRuns++;
      assert.equal(requests.length, before);
      assert.equal(result.artifacts.length, 2);
      assert.match(result.content, /No live source evidence/);
      for (const file of result.artifacts) {
        const id = path.basename(file.url);
        assert.equal(readFileSync(artifactPath(user.id, id).full, "utf8"), file.content);
        assert.equal(artifactPath("different-owner", id), null);
      }
      continue;
    }
    modelRuns++;
    assert(result.content.includes(marker), key + " did not relay provider content: " + result.content);
    const [sent, received] = requests.slice(before);
    assert.equal(sent.model, "fixture");
    assert.equal(sent.temperature, 0);
    assert.equal(sent.messages.at(-1).content, task);
    assert.match(sent.messages[0].content, /Memory and Second Brain access are off/);
    assert(!sent.tools?.some((t) => /memory|second_brain/.test(t.function.name)));
    if (sent.tools?.some((t) => ["calculator", "get_current_datetime"].includes(t.function.name))) {
      toolRuns++;
      assert.deepEqual(events.map((e) => e.type), ["tool.requested", "tool.completed"]);
      const tool = received.messages.at(-1);
      assert.equal(tool.role, "tool");
      assert.equal(tool.tool_call_id, "fixture-call");
      const output = JSON.parse(tool.content);
      if (events[0].toolKey === "calculator") assert.equal(output.result, 45);
      else assert.equal(output.timezone, "Asia/Singapore");
    }
  }
  assert(toolRuns > 0);
  assert.equal(await prisma.toolExecution.count({ where: { workspaceId: ws.id, status: "COMPLETED" } }), toolRuns);
  console.log(`Catalogue matched. ${modelRuns} HTTP fixture runs, ${toolRuns} real local tool returns, ${socialRuns} social calendar runs.`);

  for (const status of ["NEEDS_INFORMATION", "FAILED", "PREPARED_ACTION", "REQUIRES_CONNECTOR", "CAPABILITY_MISMATCH", "COMPLETED"]) {
    reply = () => ({ content: JSON.stringify({ status, summary: "Summary", content: "Body", artifacts: [{ name: "unverified" }] }) });
    const output = await invoke("general", "Check status");
    assert.equal(output.status, status);
    assert.equal(output.content, "Body");
    assert.equal(output.artifacts, undefined);
  }
  reply = () => ({ content: "I have sent the email." });
  assert.equal((await invoke("email_writer", "Draft an email")).status, "FAILED");
  reply = () => ({ content: " " });
  assert.equal((await invoke("general", "Check status")).status, "FAILED");
  reply = ({ messages }) => messages.at(-1).role === "tool" ? { content: "Done" } : call("calculator", { expression: "1 / 0" });
  assert.equal((await invoke("general", "Calculate")).status, "FAILED");
  reply = ({ messages }) => messages.at(-1).role === "tool" ? { content: "Done" } : call("write_local_memory", { content: "Blocked note" });
  assert.equal((await invoke("general", "Save a note")).status, "FAILED");
  assert.equal(await prisma.memoryRecord.count(), 0);

  const ollama = universalProviderRegistry.getAdapter("OLLAMA");
  const config = { baseUrl: origin, defaultModel: "local" };
  assert.equal((await ollama.testConnection(config)).status, "MISCONFIGURED");
  ollamaModels = [{ name: "another" }];
  assert.equal((await ollama.testConnection(config)).status, "MISCONFIGURED");
  ollamaModels = [{ name: "local:latest" }];
  assert.equal((await ollama.testConnection(config)).success, true);
  const calc = { id: "one", name: "calculator", arguments: { expression: "3+3" } };
  await ollama.generate([
    { role: "assistant", content: "", toolCalls: [calc] },
    { role: "tool", name: calc.name, toolCallId: calc.id, content: "6" },
  ], {}, config);
  const replay = requests.at(-1).messages;
  assert.equal(replay[0].tool_calls[0].function.name, calc.name);
  assert.equal(replay[1].tool_name, calc.name);
  console.log("Verified status propagation, false claims, failure handling, access controls and local model selection.");
} finally {
  process.chdir(previousDirectory);
  globalThis.fetch = realFetch;
  agentReachService.executeResearch = previousResearch;
  server.close();
  await prisma.$disconnect();
}
