// Checks the desktop OAuth fixes: Microsoft 365 sign-in with PKCE (no client secret, works for every
// user once NEXUS ships its client id), the operator override with a secret, and "Test" refreshing
// expired OAuth tokens instead of marking a healthy connection broken. Fake network, throwaway DB.
//   npm run test:oauth-desktop
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-oauth-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "oauth-test-key-0123456789abcdef0123456789abcdef";
delete process.env.MICROSOFT_CLIENT_ID;
delete process.env.MICROSOFT_CLIENT_SECRET;
for (const k of ["GOOGLE_CONNECTOR_CLIENT_ID", "GOOGLE_CONNECTOR_CLIENT_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "NEXUS_GOOGLE_CLIENT_ID", "NEXUS_GOOGLE_CLIENT_SECRET"]) delete process.env[k];

const { prisma } = await import("../lib/prisma.ts");
const clients = await import("../lib/nexus/connectors/core/oauth-clients.ts");
const { Microsoft365Connector } = await import("../lib/nexus/connectors/adapters/microsoft/microsoft.connector.ts");
const { GoogleGmailConnector } = await import("../lib/nexus/connectors/adapters/google/gmail.connector.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { connectorService } = await import("../lib/nexus/connectors/service.ts");

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
  passed += 1;
  console.log(`ok - ${name}`);
}
const realFetch = globalThis.fetch;
function fakeMicrosoft() {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : null;
    calls.push({ url: u, body, auth: init.headers && (init.headers.Authorization || init.headers.authorization) });
    if (u.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "ms-access-" + calls.length, refresh_token: "ms-refresh", expires_in: 3600, scope: "User.Read Mail.Read" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u.endsWith("/v1.0/me")) return new Response(JSON.stringify({ mail: "karthik@example.com" }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response("{}", { status: 404 });
  };
  return calls;
}

const ms = new Microsoft365Connector();
const S256 = (v) => crypto.createHash("sha256").update(v).digest("base64url");

try {
  await check("no client id anywhere: a plain message instead of 'environment variable is missing'", async () => {
    clients.NEXUS_OAUTH_CLIENTS.microsoft = "";
    await assert.rejects(ms.getAuthorizationUrl({ state: "s1", redirectUri: "http://localhost:3000/api/connectors/oauth/callback/microsoft_365" }), /Microsoft 365 sign-in isn't available in this version of NEXUS/);
  });

  await check("shipped client id: PKCE challenge on the sign-in URL, verifier (not a secret) on the code exchange; refresh without a secret", async () => {
    clients.NEXUS_OAUTH_CLIENTS.microsoft = "00000000-1111-2222-3333-444444444444";
    const state = "state-abc";
    const redirectUri = "http://localhost:3000/api/connectors/oauth/callback/microsoft_365";
    const url = new URL(await ms.getAuthorizationUrl({ state, redirectUri }));
    assert.equal(url.searchParams.get("client_id"), "00000000-1111-2222-3333-444444444444");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("code_challenge"), S256(clients.pkceVerifier(state)));
    assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
    assert.ok(!url.toString().includes(clients.pkceVerifier(state)), "the verifier never goes to Microsoft before the exchange");

    const calls = fakeMicrosoft();
    const tokens = await ms.handleOAuthCallback({ code: "auth-code", redirectUri, state });
    assert.equal(tokens.accountIdentifier, "karthik@example.com");
    const exchange = calls.find((c) => c.url.endsWith("/token"));
    assert.equal(exchange.body.code_verifier, clients.pkceVerifier(state));
    assert.equal(exchange.body.client_secret, undefined, "no secret for an installed app");
    assert.equal(exchange.body.grant_type, "authorization_code");
    await assert.rejects(ms.handleOAuthCallback({ code: "auth-code", redirectUri }), /without its state/);

    await ms.refreshCredentials({ refreshToken: "ms-refresh" });
    const refresh = calls.filter((c) => c.url.endsWith("/token")).pop();
    assert.equal(refresh.body.grant_type, "refresh_token");
    assert.equal(refresh.body.client_secret, undefined);
  });

  await check("operator's own app (id + secret in the environment) uses the secret and no PKCE", async () => {
    process.env.MICROSOFT_CLIENT_ID = "operator-app";
    process.env.MICROSOFT_CLIENT_SECRET = "operator-secret";
    const url = new URL(await ms.getAuthorizationUrl({ state: "s2", redirectUri: "http://localhost:3000/cb" }));
    assert.equal(url.searchParams.get("client_id"), "operator-app");
    assert.equal(url.searchParams.get("code_challenge"), null);
    const calls = fakeMicrosoft();
    await ms.handleOAuthCallback({ code: "c", redirectUri: "http://localhost:3000/cb", state: "s2" });
    const exchange = calls.find((c) => c.url.endsWith("/token"));
    assert.equal(exchange.body.client_secret, "operator-secret");
    assert.equal(exchange.body.code_verifier, undefined);
    delete process.env.MICROSOFT_CLIENT_ID;
    delete process.env.MICROSOFT_CLIENT_SECRET;
  });

  await check("Google: no client anywhere gives a plain message, not 'environment variable is missing'", async () => {
    const gmail = new GoogleGmailConnector();
    await assert.rejects(gmail.getAuthorizationUrl({ state: "g0", redirectUri: "http://localhost:3000/cb" }), /Google sign-in is not configured/);
  });

  await check("Google one tap: shipped client, PKCE on the sign-in URL, read + drafts only, verifier and client secret on the exchange", async () => {
    process.env.NEXUS_GOOGLE_CLIENT_ID = "123-abc.apps.googleusercontent.com";
    process.env.NEXUS_GOOGLE_CLIENT_SECRET = "shipped-test-value";
    const gmail = new GoogleGmailConnector();
    const state = "g-state";
    const redirectUri = "http://localhost:4123/api/connectors/oauth/callback/google_gmail";
    const url = new URL(await gmail.getAuthorizationUrl({ state, redirectUri }));
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(url.searchParams.get("client_id"), "123-abc.apps.googleusercontent.com");
    assert.equal(url.searchParams.get("code_challenge"), S256(clients.pkceVerifier(state)));
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
    const scopes = url.searchParams.get("scope").split(" ");
    assert.ok(scopes.includes("https://www.googleapis.com/auth/gmail.readonly") && scopes.includes("https://www.googleapis.com/auth/gmail.compose"));
    assert.ok(!scopes.some((s) => /gmail\.modify|mail\.google\.com/.test(s)), "no permission to change or delete mail");
    assert.ok(!url.toString().includes("shipped-test-value"), "the client secret never goes into the sign-in URL");
    assert.ok(!url.toString().includes(clients.pkceVerifier(state)));

    const calls = [];
    globalThis.fetch = async (u, init = {}) => {
      const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : null;
      calls.push({ url: String(u), body });
      if (String(u) === "https://oauth2.googleapis.com/token") {
        if (body.code === "bad") return new Response(JSON.stringify({ error: "invalid_grant", error_description: "Bad Request" }), { status: 400, headers: { "content-type": "application/json" } });
        return new Response(JSON.stringify({ access_token: "g-access", refresh_token: "g-refresh", expires_in: 3599, scope: "a b" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (String(u).endsWith("/users/me/profile")) return new Response(JSON.stringify({ emailAddress: "ali@example.com" }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response("{}", { status: 404 });
    };
    const tokens = await gmail.handleOAuthCallback({ code: "ok", redirectUri, state });
    assert.equal(tokens.accountIdentifier, "ali@example.com");
    assert.equal(tokens.refreshToken, "g-refresh");
    const exchange = calls.find((c) => c.url.endsWith("/token"));
    assert.equal(exchange.body.code_verifier, clients.pkceVerifier(state));
    assert.equal(exchange.body.client_secret, "shipped-test-value");
    await assert.rejects(gmail.handleOAuthCallback({ code: "ok", redirectUri }), /without its state/);
    await assert.rejects(gmail.handleOAuthCallback({ code: "bad", redirectUri, state }), /Google did not complete the sign-in: Bad Request/);
    const refreshed = await gmail.refreshCredentials({ refreshToken: "g-refresh" });
    assert.equal(refreshed.accessToken, "g-access");
    assert.equal(calls.filter((c) => c.url.endsWith("/token")).pop().body.grant_type, "refresh_token");
  });

  await check("Google: an operator's own app in the environment wins over the shipped one", async () => {
    process.env.GOOGLE_CONNECTOR_CLIENT_ID = "operator.apps.googleusercontent.com";
    process.env.GOOGLE_CONNECTOR_CLIENT_SECRET = "operator-value";
    const c = clients.googleClient();
    assert.equal(c.clientId, "operator.apps.googleusercontent.com");
    assert.equal(c.clientSecret, "operator-value");
    assert.equal(c.shipped, false);
    delete process.env.GOOGLE_CONNECTOR_CLIENT_ID;
    delete process.env.GOOGLE_CONNECTOR_CLIENT_SECRET;
    assert.equal(clients.googleClient().shipped, true);
  });

  await check("'Test' refreshes an expired OAuth token first, so a healthy connection stays CONNECTED", async () => {
    const seen = { refresh: 0, testedWith: null };
    connectorRegistry.register({
      key: "fake_oauth",
      name: "Fake OAuth",
      category: "PRODUCTIVITY",
      authType: "OAUTH2",
      status: "ACTIVE",
      description: "test",
      listTools: () => [],
      async refreshCredentials() {
        seen.refresh += 1;
        return { accessToken: "fresh-token", refreshToken: "r", expiresIn: 3600 };
      },
      async testConnection(creds) {
        seen.testedWith = creds.accessToken;
        return creds.accessToken === "fresh-token" ? { success: true, status: "CONNECTED", latencyMs: 1 } : { success: false, status: "ERROR", latencyMs: 1, error: "401" };
      },
      async executeTool() {
        return { success: true, status: "SUCCESS", data: {}, fetchedAt: new Date().toISOString(), isLive: true };
      },
    });
    const user = await prisma.user.create({ data: { firebaseUid: "fb_oauth", email: "oauth@nexus.test" } });
    const ws = await prisma.workspace.create({ data: { name: "w", slug: "w-oauth", type: "PERSONAL", ownerId: user.id } });
    await prisma.connectorDefinition.upsert({
      where: { key: "fake_oauth" },
      update: {},
      create: { key: "fake_oauth", name: "Fake OAuth", description: "test", category: "PRODUCTIVITY", authType: "OAUTH2", status: "ACTIVE" },
    });
    const saved = await connectorService.saveConnection({
      workspaceId: ws.id,
      connectorKey: "fake_oauth",
      connectedByUserId: user.id,
      displayName: "Fake",
      credentials: { accessToken: "stale-token", refreshToken: "r" },
      expiresAt: new Date(Date.now() - 3600 * 1000),
    });
    const result = await connectorService.testConnection(saved.id, ws.id);
    assert.equal(seen.refresh, 1, "refreshed before testing");
    assert.equal(seen.testedWith, "fresh-token");
    assert.equal(result.success, true);
    const row = await prisma.connectorConnection.findUnique({ where: { id: saved.id } });
    assert.equal(row.status, "CONNECTED");
    assert.ok(row.expiresAt.getTime() > Date.now());
  });
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}

console.log(`\n${passed} checks passed`);
