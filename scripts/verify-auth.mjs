import { hashPassword } from "../lib/auth/password.ts";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { initializeApp as adminApp } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { settingsSchema, profileSchema } from "../lib/auth/validation.ts";
import { safeReturnPath, defaultSettings } from "../lib/auth/types.ts";
import { formatCurrency, formatDate, formatTime, greeting } from "../lib/auth/format.ts";
const projectId = "demo-nexus-auth", origin = "http://127.0.0.1:5174", emulator = "http://127.0.0.1:9099";
const directory = mkdtempSync(path.join(tmpdir(), "nexus-auth-"));
const databaseUrl = `file:${path.join(directory, "acceptance.db").replaceAll("\\", "/")}`;
const env = { ...process.env, NEXUS_DESKTOP: "0", NEXUS_CASE_DEMO: "0", NEXT_TELEMETRY_DISABLED: "1", SESSION_SECRET: randomBytes(32).toString("hex"), NEXUS_CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("hex"), NEXUS_REEL_SCHEDULER: "off", NEXUS_BRIEF_SCHEDULER: "off", NEXUS_DIST_DIR: ".next-auth-test", DATABASE_URL: databaseUrl, APP_ORIGIN: origin, FIREBASE_PROJECT_ID: projectId, FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099", FIREBASE_CLIENT_EMAIL: "", FIREBASE_PRIVATE_KEY: "", AUTH_REQUIRE_VERIFIED_EMAIL: "false", NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key", NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`, NEXT_PUBLIC_FIREBASE_PROJECT_ID: projectId, NEXT_PUBLIC_FIREBASE_APP_ID: "demo-app", NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: emulator, NODE_ENV: "development" };
process.env.FIREBASE_AUTH_EMULATOR_HOST = env.FIREBASE_AUTH_EMULATOR_HOST;
const admin = adminAuth(adminApp({ projectId }, "acceptance"));
const db = new PrismaClient({ datasourceUrl: databaseUrl });
let server;
async function stop() {
  if (!server || server.exitCode != null) return;
  const stopped = new Promise(resolve => server.once("exit", resolve));
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  else server.kill("SIGTERM");
  await stopped;
  server = undefined;
}
async function start() {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "5174"], { env, stdio: "ignore" });
  for (let attempt = 0; attempt < 120; attempt++) { try { if ((await fetch(`${origin}/login`)).status === 200) return; } catch {} await new Promise(r => setTimeout(r, 500)); }
  throw new Error("Acceptance server did not become ready.");
}
async function call(url, { cookie, method = "GET", data, from = origin } = {}) {
  return fetch(`${origin}${url}`, { method, redirect: "manual", headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method !== "GET" ? { Origin: from, "Content-Type": "application/json" } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
}
async function identity(email) {
  const response = await fetch(`${emulator}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: randomBytes(26).toString("base64url") + "!aA3", returnSecureToken: true }) });
  assert.equal(response.status, 200, "Emulator signup succeeds"); return response.json();
}
async function session(idToken) { const response = await call("/api/auth/session", { method: "POST", data: { idToken } }); assert.equal(response.status, 200, "Verified identity establishes session"); return { cookie: response.headers.get("set-cookie").split(";")[0], flags: response.headers.get("set-cookie"), user: (await response.json()).user }; }
try {
  await fetch(`${emulator}/emulator/v1/projects/${projectId}/config`);
  migrateDatabase(databaseUrl);
  await start();
  assert.equal((await call("/api/ready")).status, 200, "supported bootstrap is ready");
  for (const url of ["/app", "/app/profile", "/app/settings"]) { const response = await call(url); assert.ok([307, 308].includes(response.status)); assert.ok(response.headers.get("location").startsWith("/login")); }
  assert.equal((await call("/api/me")).status, 401);
  assert.equal((await call("/api/auth/session", { method: "POST", data: { idToken: "invalid" } })).status, 401);
  assert.equal((await call("/api/auth/session", { method: "POST", data: { idToken: "invalid" }, from: "https://attacker.invalid" })).status, 403);
  console.log("PASS · protected routes, unauthenticated API, invalid tokens and CSRF origin rejection");
  const stamp = Date.now(); const one = await identity(`one-${stamp}@nexus.invalid`), two = await identity(`two-${stamp}@nexus.invalid`);
  const first = await session(one.idToken), second = await session(two.idToken);
  assert.ok(first.flags.includes("HttpOnly") && first.flags.includes("SameSite=lax") && first.flags.includes("Path=/"));
  assert.ok(!first.cookie.startsWith("nexus_session=nx_"), "Firebase issues the provider session");
  await session(one.idToken);
  assert.equal(await db.user.count(), 2); assert.equal(await db.userSettings.count(), 2);
  assert.equal(first.user.settings.timezone, "Asia/Singapore"); assert.equal(first.user.settings.currency, "SGD"); assert.equal(first.user.displayName, null);
  assert.equal((await call("/app", { cookie: first.cookie })).status, 200);
  assert.equal((await call("/login", { cookie: first.cookie })).status, 307);
  console.log("PASS · Firebase Admin cookie verification, authenticated access, atomic defaults, UID uniqueness and safe identity");
  assert.equal((await call("/api/me/profile", { cookie: first.cookie, method: "PATCH", data: { displayName: "Asha", firstName: "Asha" } })).status, 200);
  assert.equal((await call("/api/me/profile", { cookie: first.cookie, method: "PATCH", data: { userId: second.user.id, displayName: "tampered" } })).status, 400);
  assert.equal((await call("/api/me/profile", { cookie: first.cookie, method: "PATCH", data: { email: "other@nexus.invalid" } })).status, 400);
  assert.equal((await call("/api/me/settings", { cookie: first.cookie, method: "PATCH", data: { timezone: "Asia/Kolkata", currency: "INR", locale: "en-IN", dateFormat: "YYYY-MM-DD", timeFormat: "12h", reduceMotion: true } })).status, 200);
  assert.equal((await call("/api/me/settings", { cookie: first.cookie, method: "PATCH", data: { userId: second.user.id, reduceMotion: true } })).status, 400);
  assert.equal((await call("/api/me/settings", { cookie: first.cookie, method: "PATCH", data: { timezone: "nonsense" } })).status, 400);
  await session(one.idToken); const me = (await (await call("/api/me", { cookie: first.cookie })).json()).user;
  assert.equal(me.displayName, "Asha"); assert.equal(me.settings.timezone, "Asia/Kolkata");
  assert.equal((await (await call("/api/me", { cookie: second.cookie })).json()).user.displayName, null);
  assert.equal((await (await call("/api/me/settings", { cookie: second.cookie })).json()).settings.timezone, "Asia/Singapore");
  assert.ok(!settingsSchema.safeParse({ id: "tamper" }).success && !profileSchema.safeParse({ firebaseUid: "tamper" }).success);
  assert.equal(formatCurrency(1250), "S$1,250.00"); assert.match(formatCurrency(1250, me.settings), /1,250/);
  const time = new Date("2026-10-05T03:00:00Z"); assert.equal(formatDate(time, me.settings), "2026-10-05"); assert.match(formatTime(time, me.settings), /8:30/); assert.equal(greeting(defaultSettings, time), "Good morning");
  assert.equal(safeReturnPath("//attacker.invalid/app"), "/app"); assert.equal(safeReturnPath("/app/profile"), "/app/profile");
  console.log("PASS · current-user ownership, strict field allowlists, preserved custom profile and user-aware formatting");
  const local = { identifier: "local_fixture", password: randomBytes(24).toString("base64url") };
  await db.user.create({ data: {
    firebaseUid: "local_fixture_uid", email: "account@fixture.invalid", username: local.identifier,
    passwordHash: hashPassword(local.password), accessStatus: "ACTIVE", subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: new Date(Date.now() + 86400000), settings: { create: {} },
  } });
  const localLogin = async () => {
    const res = await call("/api/auth/login", { method: "POST", data: local });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal((await res.json()).user.hasActiveSubscription, true);
    return res.headers.get("set-cookie").split(";")[0];
  };
  const localCookie = await localLogin();
  const workspace = await call("/api/workspaces", { cookie: localCookie, method: "POST", data: { name: "Synthetic Business" } });
  assert.equal(workspace.status, 201);
  const workspaceId = (await workspace.json()).workspace.id;
  const workspacePath = "/api/workspaces/" + workspaceId;
  assert.equal((await call(workspacePath + "/archive", { cookie: localCookie, method: "POST" })).status, 200);
  assert.equal((await call(workspacePath, { cookie: localCookie })).status, 200, "archive metadata remains readable");
  assert.equal((await call(workspacePath, { cookie: localCookie, method: "PATCH", data: { name: "Archived" } })).status, 409);
  assert.equal((await call(workspacePath + "/restore", { cookie: second.cookie, method: "POST" })).status, 403);
  assert.equal((await call(workspacePath + "/restore", { cookie: localCookie, method: "POST" })).status, 200);
  console.log("PASS · archived workspace rejects edits and only its owner restores it");

  const signout = await call("/api/auth/session", { cookie: localCookie, method: "DELETE" });
  assert.equal(signout.status, 200);
  assert.ok(signout.headers.get("set-cookie").includes("Max-Age=0"));
  await stop(); await start();
  const relogin = await localLogin();
  const { workspaces } = await (await call("/api/workspaces", { cookie: relogin })).json();
  assert.equal(workspaces.filter(w => w.type === "PERSONAL").length, 1);
  assert.ok(workspaces.some(w => w.id === workspaceId && w.type === "BUSINESS"));
  for (const identifier of [local.identifier, "account@fixture.invalid", "local_fixture_uid", local.identifier, local.identifier]) {
    const response = await call("/api/auth/login", { method: "POST", data: { identifier, password: "synthetic-wrong" } });
    assert.equal(response.status, 401);
  }
  const paused = await call("/api/auth/login", { method: "POST", data: local });
  assert.equal(paused.status, 429, "all local aliases share the login pause");
  assert.ok(Number(paused.headers.get("retry-after")) > 0);
  console.log("PASS · local password, personal and business workspaces, sign-out, restart and sign-in");

  assert.equal((await (await call("/api/me", { cookie: first.cookie })).json()).user.displayName, "Asha");
  assert.equal((await (await call("/api/me/settings", { cookie: first.cookie })).json()).settings.currency, "INR");
  console.log("PASS · profile, settings and server session survive application restart");
  const decoded = await admin.verifyIdToken(one.idToken);
  const expiredCookie = await admin.createSessionCookie(one.idToken, { expiresIn: 5 * 60 * 1000 });
  const payload = JSON.parse(Buffer.from(expiredCookie.split(".")[1], "base64url")); payload.exp = 1;
  const expired = expiredCookie.split("."); expired[1] = Buffer.from(JSON.stringify(payload)).toString("base64url");
  assert.equal((await call("/api/me", { cookie: `nexus_session=${expired.join(".")}` })).status, 401);
  assert.equal((await call("/api/me", { cookie: "nexus_session=garbage" })).status, 401);
  await admin.updateUser(decoded.uid, { disabled: true });
  assert.equal((await call("/api/me", { cookie: first.cookie })).status, 401);
  const logout = await call("/api/auth/session", { cookie: second.cookie, method: "DELETE" });
  assert.equal(logout.status, 200); assert.ok(logout.headers.get("set-cookie").includes("Max-Age=0"));
  const reset = await fetch(`${emulator}/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-key`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestType: "PASSWORD_RESET", email: `two-${stamp}@nexus.invalid` }) });
  assert.equal(reset.status, 200);
  console.log("PASS · expired/tampered cookies, disabled account rejection, logout clearing and Firebase password reset");
} finally { await stop(); await db.$disconnect(); rmSync(directory, { recursive: true, force: true }); }
