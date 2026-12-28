// Checks what a new user sees before any AI is connected: the shipped app says
// "connect an AI" instead of answering with the built-in template engine.
// Creates its own throwaway database, so it can run on any machine:
//   npm run test:ai-setup
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-ai-setup-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.NEXUS_AI_SETTINGS_PATH = path.join(TMP, "no-settings.json");
for (const key of ["AI_PROVIDER", "NEXUS_ALLOW_DETERMINISTIC", "NVIDIA_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"]) {
  delete process.env[key];
}

const { prisma } = await import("../lib/prisma.ts");
const ai = await import("../lib/ai/connection.service.ts");
const starter = await import("../lib/ai/starter-models.ts");
const setupAi = await import("../lib/ai/setup-ai.server.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

function withNodeEnv(value, fn) {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = value;
  try {
    return fn();
  } finally {
    process.env.NODE_ENV = before;
  }
}

// Make the no-provider checks independent of any real Ollama installation on the machine.
const { universalProviderRegistry } = await import("../lib/ai/universal-registry.ts");
const ollama = universalProviderRegistry.getAdapter("OLLAMA");
const testOllama = ollama.testConnection;
ollama.testConnection = async () => ({ success: false, latencyMs: 0, status: "UNREACHABLE" });

const RUN = `aisetup_${Date.now()}`;
const userId = `${RUN}_user`;
const workspaceId = `${RUN}_ws`;
await prisma.user.create({
  data: {
    id: userId,
    firebaseUid: `fb_${RUN}`,
    email: `${RUN}@nexus.test`,
    // A desktop owner, as desktop/lib/db.js createLocalAdmin makes one.
    accessStatus: "ACTIVE",
    subscriptionStatus: "ACTIVE",
    subscriptionPlan: "ENTERPRISE",
    subscriptionStartedAt: new Date(),
    subscriptionExpiresAt: new Date("2099-12-31T00:00:00Z"),
  },
});
await prisma.workspace.create({ data: { id: workspaceId, name: workspaceId, slug: workspaceId, type: "PERSONAL", ownerId: userId } });
await prisma.workspaceMember.create({ data: { workspaceId, userId, role: "OWNER" } });
const { executeNexusCommand } = await import("../lib/nexus/orchestration/service.ts");

try {
  await check("the template engine stands in only in development, tests, or when explicitly allowed", () => {
    assert.equal(withNodeEnv("production", () => ai.deterministicFallbackAllowed()), false);
    assert.equal(withNodeEnv("development", () => ai.deterministicFallbackAllowed()), true);
    process.env.NEXUS_ALLOW_DETERMINISTIC = "1";
    assert.equal(withNodeEnv("production", () => ai.deterministicFallbackAllowed()), true);
    delete process.env.NEXUS_ALLOW_DETERMINISTIC;
  });

  await check("a new key starts on a current model; an OpenRouter key only on a free one", () => {
    const { pickStarterModel, GEMINI_DEFAULT_MODEL } = starter;
    assert.equal(pickStarterModel("GEMINI", [{ id: "gemini-3.1-flash-lite" }, { id: "gemini-3.6-flash" }]), "gemini-3.6-flash");
    assert.equal(GEMINI_DEFAULT_MODEL, "gemini-3.6-flash", "not the retired gemini-1.5-flash");
    assert.equal(
      pickStarterModel("OPENROUTER", [{ id: "openai/gpt-5" }, { id: "someone/new-model:free" }]),
      "someone/new-model:free",
      "a free key must never land on a paid model"
    );
    assert.equal(pickStarterModel("OPENROUTER", [{ id: "openai/gpt-5" }]), null);
    assert.equal(pickStarterModel("NVIDIA", [{ id: "x/no-tools", supportsTools: false }, { id: "y/tools" }]), "y/tools");
    assert.equal(pickStarterModel("GEMINI", []), null);
  });

  await check("re-saving a connection with a new default model leaves that model as its only one", async () => {
    const first = await ai.connectionService.saveConnection(workspaceId, userId, {
      name: "Test Gemini",
      providerType: "GEMINI",
      defaultModel: "gemini-3.1-flash-lite",
      isDefault: false,
    });
    const again = await ai.connectionService.saveConnection(workspaceId, userId, {
      id: first.id,
      name: "Test Gemini",
      providerType: "GEMINI",
      defaultModel: "gemini-3.6-flash",
    });
    assert.equal(again.id, first.id, "updated, not duplicated");
    assert.deepEqual(again.models.map((m) => m.modelId), ["gemini-3.6-flash"]);
    assert.equal(again.isDefault, false, "an update without isDefault keeps the flag");
    await ai.connectionService.deleteConnection(first.id, workspaceId);
  });

  await check("the error says what to do in plain words", () => {
    const err = new ai.AiNotConfiguredError();
    assert.equal(ai.isAiNotConfigured(err), true);
    assert.equal(ai.isAiNotConfigured(new Error("other")), false);
    assert.match(err.message, /AI Setup/);
    assert.match(err.message, /free/);
  });

  await check("a workspace never borrows another workspace's AI credentials", async () => {
    const anotherWorkspaceId = `${RUN}_other_ws`;
    await prisma.workspace.create({
      data: { id: anotherWorkspaceId, name: "Other Workspace", slug: anotherWorkspaceId, type: "BUSINESS", ownerId: userId },
    });
    await prisma.workspaceMember.create({ data: { workspaceId: anotherWorkspaceId, userId, role: "OWNER" } });
    const stored = await import("../lib/ai/store.ts");
    const fixtureKey = "fixture-credential-for-other-workspace";
    const connection = await ai.connectionService.saveConnection(anotherWorkspaceId, userId, {
      name: "Fixture OpenAI",
      providerType: "OPENAI",
      defaultModel: "gpt-4o-mini",
      apiKey: fixtureKey,
      isDefault: true,
    });

    try {
      stored.saveStoredSettings(anotherWorkspaceId, { provider: "openai", apiKey: fixtureKey });
      assert.equal(stored.getStoredSettings(anotherWorkspaceId)?.apiKey, fixtureKey);
      assert.equal(stored.getStoredSettings(workspaceId), null);
      assert.equal(stored.getStoredSettings(), null);
      stored.resetStoredSettings(anotherWorkspaceId);

      const own = await ai.connectionService.resolveActiveProvider(anotherWorkspaceId, { userId });
      assert.equal(own.connectionId, connection.id);
      const current = await ai.connectionService.resolveActiveProvider(workspaceId, { userId });
      assert.notEqual(current.connectionId, connection.id);
      assert.notEqual(current.config.apiKey, fixtureKey);
    } finally {
      stored.resetStoredSettings(anotherWorkspaceId);
      await ai.connectionService.deleteConnection(connection.id, anotherWorkspaceId);
    }
  });

  await check("with no AI anywhere, the shipped app refuses instead of answering with canned text", async () => {
    process.env.NODE_ENV = "production";
    await assert.rejects(ai.connectionService.resolveActiveProvider(workspaceId, { userId }), (err) => ai.isAiNotConfigured(err));
  });

  await check("a command typed with no AI gets the 'connect an AI' reply and a link to AI Setup", async () => {
    process.env.NODE_ENV = "production";
    const events = [];
    const res = await executeNexusCommand({
      userId,
      workspaceId,
      contextType: "WORKSPACE",
      command: "Write a caption for my bakery",
      onEvent: (e) => events.push(e),
    });
    // The SSE route streams these events as they happen, then the returned result as command.result,
    // so the browser sees command.failed first; it must already carry the setup route.
    const failed = events.find((e) => e.type === "command.failed");
    assert.ok(failed, "command.failed is streamed before the final result");
    assert.equal(failed.payload?.status, "AI_NOT_CONFIGURED");
    assert.equal(failed.actionRoute, `/app/w/${workspaceId}/ai`);
    assert.equal(failed.message, ai.AI_NOT_CONFIGURED_MESSAGE);
    assert.equal(res.status, "FAILED");
    assert.equal(res.result.status, "AI_NOT_CONFIGURED");
    assert.equal(res.result.content, ai.AI_NOT_CONFIGURED_MESSAGE);
    assert.equal(res.result.navigationRoute, `/app/w/${workspaceId}/ai`);
    const reply = await prisma.message.findFirst({ where: { conversationId: res.conversationId, role: "NEXUS" } });
    assert.equal(reply.content, ai.AI_NOT_CONFIGURED_MESSAGE, "the conversation shows the same plain message");
  });

  await check("in development the template engine still stands in, and says it is the template engine", async () => {
    process.env.NODE_ENV = "development";
    const runtime = await ai.connectionService.resolveActiveProvider(workspaceId, { userId });
    assert.equal(runtime.providerType, "DETERMINISTIC", "so features like reel captions can tell it is not a real model");
  });

  await check("the Getting started tour only runs on a real AI, never the template engine", async () => {
    process.env.NODE_ENV = "production";
    assert.equal(await setupAi.resolveTourAi(workspaceId, userId), null, "no AI: the tour sends you to the setup guide");
    process.env.NODE_ENV = "development";
    assert.equal(await setupAi.resolveTourAi(workspaceId, userId), null, "the template engine doesn't count as your AI");
  });
} finally {
  ollama.testConnection = testOllama;
  process.env.NODE_ENV = "development";
  await prisma.$disconnect();
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${passed} checks passed`);
