// Run with node --import tsx. Migrate an isolated SQLite file before importing any application code.
import { TEST_DB_URL } from "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";

const originalDirectory = process.cwd();
const scratch = path.dirname(TEST_DB_URL.slice("file:".length));
const origin = "http://localhost:4784";
Object.assign(process.env, {
  NODE_ENV: "production", NEXUS_DESKTOP: "0", NEXUS_CASE_DEMO: "0",
  NEXUS_APP_ORIGIN: origin, NEXUS_AI_SETTINGS_PATH: path.join(scratch, "settings.json"),
  NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE: "legacy",
  GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", GOOGLE_CONNECTOR_CLIENT_ID: "",
  GOOGLE_CONNECTOR_CLIENT_SECRET: "", NEXUS_GOOGLE_CLIENT_ID: "", NEXUS_GOOGLE_CLIENT_SECRET: "",
  SERPER_API_KEY: "installation-only",
});
delete process.env.NEXUS_ADMIN_UID;
globalThis.fetch = async () => assert.fail("Workspace boundary tests must run offline");

// Provide only the Next request cookie context. Session validation, authorization, routes,
// file writes, transactions and queries run with the actual server implementations.
const require = createRequire(import.meta.url);
const cookies = new Map();
require.cache[require.resolve("server-only")] = { exports: {} };
require.cache[require.resolve("next/headers")] = { exports: { cookies: async () => cookies } };
const { NextRequest } = require("next/server");
const { prisma: db } = require("../lib/prisma.ts");
const { hashPassword } = require("../lib/auth/password.ts");
const { SESSION_COOKIE, signServerSession } = require("../lib/auth/server.ts");
const agents = require("../lib/workspaces/agent.service.ts");
const { executeNexusCommand } = require("../lib/nexus/orchestration/service.ts");
const workspaceRoute = "../app/api/workspaces/[workspaceId]/";
const deploymentRoute = workspaceRoute + "deployments/[deploymentId]/";
const configure = require(deploymentRoute + "configure/route.ts");
const connectorAccess = require(deploymentRoute + "connector-access/route.ts");
const test = require(deploymentRoute + "test/route.ts");
const runs = require(deploymentRoute + "runs/route.ts");
const workflows = require(workspaceRoute + "workflows/route.ts");
const vault = require(workspaceRoute + "settings/agent-keys/route.ts");
const google = require(workspaceRoute + "settings/google-oauth/route.ts");
const installation = require("../app/api/settings/google-oauth/route.ts");
const conversations = require("../app/api/nexus/conversations/route.ts");
const conversation = require("../app/api/nexus/conversations/[conversationId]/route.ts");

function signIn(user) {
  const value = signServerSession({ uid: user.firebaseUid, email: user.email, email_verified: true });
  cookies.set(SESSION_COOKIE, { value });
}

let requests = 0;
async function request(handler, params, body, expected = 200, from = origin) {
  const url = new URL("/api/fixture", origin);
  if (params.workspaceId) url.searchParams.set("workspaceId", params.workspaceId);
  const req = new NextRequest(url, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", origin: from },
    body: JSON.stringify(body),
  });
  const response = await handler(req, { params: Promise.resolve(params) });
  const result = await response.json();
  assert.equal(response.status, expected, result.error);
  assert.equal(response.headers.get("cache-control"), "no-store");
  requests++;
  return result;
}

function account(name, isAdmin = false) {
  return db.user.create({ data: {
    email: name + "@nexus.test", firebaseUid: "fixture-" + name, isAdmin,
    passwordHash: hashPassword("synthetic-local-password"),
    accessStatus: "ACTIVE", subscriptionStatus: "ACTIVE", settings: { create: {} },
    subscriptionExpiresAt: new Date(Date.now() + 86_400_000),
  } });
}

try {
  // All paths resolved against cwd (in particular the workspace credential files) stay disposable.
  process.chdir(scratch);
  const owner = await account("owner");
  const member = await account("member");
  const outsider = await account("outsider");
  const admin = await account("operator", true);
  const createWorkspace = (name, members) => db.workspace.create({ data: {
    name, slug: name, type: "BUSINESS", ownerId: owner.id,
    members: { create: [{ userId: owner.id, role: "OWNER" }, ...members] },
  } });
  const { id: workspaceId } = await createWorkspace("first", [
    { userId: member.id, role: "MEMBER" }, { userId: admin.id, role: "ADMIN" },
  ]);
  const other = await createWorkspace("second", []);
  const params = { workspaceId };
  const otherParams = { workspaceId: other.id };
  await request(workflows.GET, params, undefined, 401);
  signIn(outsider);
  await request(workflows.GET, params, undefined, 403);
  await request(conversations.GET, params, undefined, 403);
  await assert.rejects(executeNexusCommand({ ...params, userId: outsider.id, contextType: "WORKSPACE", command: "Test" }), { status: 403 });
  await assert.rejects(executeNexusCommand({ ...params, userId: owner.id, contextType: "GLOBAL", command: "Test" }), { status: 400 });

  const list = user => agents.getWorkspaceWorkforce(workspaceId, user.id, db, true);
  assert.deepEqual(await list(member), []);
  await agents.seedAgentDefinitions(db);
  const revoke = key => db.agentEntitlement.create({ data: {
    workspace: { connect: { id: workspaceId } }, agentDefinition: { connect: { key } }, status: "REVOKED",
  } });
  await revoke("finance");
  await revoke("property_agent_assistant");
  const team = await list(owner);
  assert.ok(team.length);
  assert.ok(!team.some(row => ["finance", "property_agent_assistant"].includes(row.agentKey)));
  await assert.rejects(agents.addPackAgent(workspaceId, owner.id, "property_agent_assistant"), { statusCode: 403 });
  const deployment = team[0];
  const target = { workspaceId, deploymentId: deployment.id };
  const newSettings = { displayName: "Reviewer", configuration: { temperature: 0.3 } };
  const readAgent = () => db.agentDeployment.findUniqueOrThrow({ where: { id: deployment.id } });
  const serverSecret = "private-provider-value";
  await db.agentDeployment.update({ where: { id: deployment.id }, data: {
    configuration: JSON.stringify({ token: serverSecret }),
  } });
  await request(configure.POST, target, newSettings, 403);
  signIn(member);
  await request(configure.POST, target, newSettings, 403);
  await request(vault.GET, params, undefined, 403);
  await request(vault.POST, params, { keys: { SERPER_API_KEY: "test" } }, 403);
  signIn(owner);
  await request(configure.POST, { ...target, ...otherParams }, newSettings, 404);
  await request(configure.POST, target, { configuration: { token: "override" } }, 400);
  await request(configure.POST, target, newSettings, 403, "https://foreign.invalid");
  const saved = await request(configure.POST, target, newSettings);
  assert.deepEqual(saved.deployment.configuration, newSettings.configuration);
  assert.equal(JSON.parse((await readAgent()).configuration).token, serverSecret);
  assert.ok(!JSON.stringify(await list(member)).includes(serverSecret));
  assert.ok(!JSON.stringify(await agents.getOperationalAgents(workspaceId)).includes(serverSecret));

  await agents.pauseDeployment(workspaceId, deployment.id, owner.id);
  assert.equal((await list(owner)).find(row => row.id === deployment.id)?.status, "PAUSED");
  const summaries = (includePaused = false) => agents.getAvailableAgentSummaries(workspaceId, includePaused);
  assert.equal((await summaries(true)).find(row => row.key === deployment.agentKey)?.active, false);
  assert.ok(!(await summaries()).some(row => row.key === deployment.agentKey));
  await request(test.POST, target, {}, 400);
  await agents.resumeDeployment(workspaceId, deployment.id, owner.id);
  const grant = { id: (await readAgent()).entitlementId };
  await db.agentEntitlement.update({ where: grant, data: { expiresAt: new Date(0) } });
  await request(test.POST, target, {}, 403);
  await request(connectorAccess.GET, target, undefined, 403);
  assert.ok(!(await summaries(true)).some(row => row.key === deployment.agentKey));
  await request(configure.POST, target, newSettings, 403);
  assert.ok(!(await list(owner)).some(row => row.id === deployment.id));
  await db.agentEntitlement.update({ where: grant, data: { expiresAt: null } });
  assert.equal(await db.nexusCommand.count(), 0);

  async function history(user, prompt) {
    const thread = await db.conversation.create({ data: {
      workspaceId, createdById: user.id, title: prompt,
      messages: { create: [{ role: "USER", content: prompt }, { role: "SYSTEM_INTERNAL", content: "Internal only" }] },
    } });
    await db.nexusCommand.create({ data: {
      workspaceId, userId: user.id, input: prompt, status: "COMPLETED", conversationId: thread.id,
      runs: { create: { workspaceId, agentDeploymentId: deployment.id, inputSummary: prompt, status: "COMPLETED" } },
    } });
    return { conversationId: thread.id };
  }
  const privateThread = await history(owner, "Private owner task");
  const myThread = await history(member, "Member task");
  signIn(member);
  await assert.rejects(executeNexusCommand({
    ...params, ...privateThread, userId: member.id, contextType: "WORKSPACE", command: "Test",
  }), { status: 403 });
  assert.equal(await db.nexusCommand.count(), 2);
  await request(conversation.GET, privateThread, undefined, 404);
  const threads = (await request(conversations.GET, params)).conversations;
  assert.deepEqual(threads.map(row => row.id), [myThread.conversationId]);
  assert.equal(threads[0].messages.length, 1);
  assert.deepEqual((await request(conversation.GET, myThread)).conversation.messages.map(row => row.role), ["USER"]);
  assert.deepEqual((await request(workflows.GET, params)).workflows.map(row => row.task), ["Member task"]);
  assert.deepEqual((await request(runs.GET, target)).runs.map(row => row.input), ["Member task"]);

  const registration = { clientId: "fixture.apps.googleusercontent.com", clientSecret: "test-oauth-secret" };
  await request(google.POST, params, registration, 403);
  signIn(owner);
  await request(installation.GET, {}, undefined, 403);
  await request(installation.POST, {}, registration, 403);
  await request(google.POST, params, registration, 403);
  assert.equal((await request(google.GET, params)).canEdit, false);
  signIn(admin);
  await request(google.POST, otherParams, registration, 403);
  await request(installation.POST, {}, { clientId: registration.clientId }, 400);
  const registered = await request(google.POST, params, registration);
  assert.equal(registered.hasSecret, true);
  assert.equal(registered.canEdit, true);
  assert.ok(!JSON.stringify(registered).includes(registration.clientSecret));
  assert.deepEqual(registered.redirectUris, ["google_gmail", "google_calendar", "google_drive"].map(
    key => origin + "/api/connectors/oauth/callback/" + key,
  ));
  assert.equal((await request(installation.GET, {})).clientId, registration.clientId);

  signIn(owner);
  const youtube = { keys: { YOUTUBE_API_KEY: "synthetic-video-key" } };
  const github = { keys: { GITHUB_PERSONAL_ACCESS_TOKEN: "synthetic-code-key" } };
  const configured = async scope => (await request(vault.GET, scope)).keys.filter(key => key.isConfigured);
  assert.deepEqual(await configured(params), []);
  await request(vault.POST, params, { keys: { UNKNOWN: "test" } }, 400);
  await request(vault.POST, params, youtube, 403, "https://foreign.invalid");
  await Promise.all([request(vault.POST, params, youtube), request(vault.POST, params, github)]);
  const stored = await configured(params);
  assert.deepEqual(stored.map(row => row.key), ["YOUTUBE_API_KEY", "GITHUB_PERSONAL_ACCESS_TOKEN"]);
  assert.ok(!JSON.stringify(stored).includes("synthetic-"));
  assert.deepEqual(await configured(otherParams), []);
  const file = path.join(scratch, "data", "workspaces", workspaceId, "agent-keys.json");
  const raw = await fs.readFile(file, "utf8");
  assert.ok(!raw.includes("synthetic-"));
  assert.ok(Object.values(JSON.parse(raw)).every(value => value.startsWith("enc:v1:")));
  assert.ok(!(await readAgent()).configuration.includes("synthetic-"));
  await fs.writeFile(file, "{");
  await request(vault.POST, params, youtube, 503);
  assert.equal(await fs.readFile(file, "utf8"), "{");

  await agents.retireDeployment(workspaceId, deployment.id, owner.id);
  assert.ok(!(await list(owner)).some(row => row.id === deployment.id));
  assert.equal((await readAgent()).status, "RETIRED");
  await db.workspace.update({ where: { id: workspaceId }, data: { status: "ARCHIVED" } });
  await request(workflows.GET, params, undefined, 409);
  await request(vault.POST, params, youtube, 409);
  await request(configure.POST, target, newSettings, 409);
  await request(test.POST, target, {}, 409);
  await assert.rejects(agents.pauseDeployment(workspaceId, deployment.id, owner.id), { status: 409, code: "WORKSPACE_ARCHIVED" });
  await db.workspace.update({ where: { id: workspaceId }, data: { status: "SUSPENDED" } });
  await request(workflows.GET, params, undefined, 403);
  await request(vault.GET, params, undefined, 403);
  console.log("Workspace boundaries passed (%d route requests, 4 accounts, 2 workspaces).", requests);
} finally {
  process.chdir(originalDirectory);
  await db.$disconnect();
}
