// Exercise the hosted launcher through a disposable HTTPS proxy and restore.
// Never inherit live provider credentials or use an existing database.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer as createHttpsServer, request as httpsRequest } from "node:https";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// fs.cp creates directories using the process umask. Restored paths must stay private.
process.umask(0o077);

const profile = process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE;
assert.ok(profile, "Build with a product profile first");
const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-hosted-"));
const key = () => randomBytes(32).toString("hex");
let server;
let proxy;
async function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode) return;
  const closed = once(server, "close");
  server.kill("SIGTERM");
  const deadline = setTimeout(() => server.kill("SIGKILL"), 5000);
  try { await closed; } finally { clearTimeout(deadline); }
}

async function waitForServer(url) {
  for (let i = 0; i < 120; i++) {
    assert.equal(server.exitCode, null, "Hosted launcher exited before readiness");
    try {
      return await fetch(url + "/api/ready", { signal: AbortSignal.timeout(10000) });
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
      await delay(250);
    }
  }
  assert.fail("Hosted launcher did not bind");
}

try {
  const env = {
    PATH: process.env.PATH, HOME: root, PORT: String(port),
    NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE: profile,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "synthetic-id",
    NEXT_PUBLIC_FIREBASE_API_KEY: "synthetic-client-setting",
    NEXT_PUBLIC_APP_URL: "https://workforce.synthetic.sg",
    FIREBASE_PROJECT_ID: "synthetic-id",
    FIREBASE_CLIENT_EMAIL: "staff@synthetic-id.iam.gserviceaccount.com",
    FIREBASE_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
    SESSION_SECRET: key(), NEXUS_CREDENTIAL_ENCRYPTION_KEY: key(),
    DATABASE_URL: "file:" + path.join(root, "db", "workspace.sqlite"),
    NEXUS_DATA_DIR: path.join(root, "data"), NEXT_TELEMETRY_DISABLED: "1",
    NEXUS_REEL_SCHEDULER: "off", NEXUS_BRIEF_SCHEDULER: "off", NEXUS_BRAIN_FOLDER: "off",
    NEXUS_TELEGRAM_CHAT: "off", NEXUS_PRODUCT_FINDER_SCHEDULER: "off",
  };
  env.APP_ORIGIN = env.APP_URL = env.NEXT_PUBLIC_APP_URL;
  fs.mkdirSync(env.NEXUS_DATA_DIR, { mode: 0o700 });
  const run = args => execFileSync(process.execPath, args, { env, timeout: 60000 });
  run(["scripts/migrate-db.mjs"]);
  run(["scripts/bind-product.mjs"]);
  const dbFile = env.DATABASE_URL.slice(5);
  const writeFixture = new DatabaseSync(dbFile);
  try {
    writeFixture.prepare('INSERT INTO "User" (id, firebaseUid, email, updatedAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP)')
      .run("staging-restore", "staging-restore", "restore@example.test");
    assert.equal(writeFixture.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get().busy, 0);
  } finally { writeFixture.close(); }
  const settingsFixture = `
    const { saveStoredSettings, getStoredSettings } = await import("./lib/ai/store.ts");
    if (process.env.NEXUS_RESTORE_FIXTURE === "write") {
      saveStoredSettings("staging-restore", { provider: "gemini", apiKey: "synthetic-restore-key" });
    } else if (getStoredSettings("staging-restore")?.apiKey !== "synthetic-restore-key") {
      throw new Error("Stored settings could not be decrypted after restore.");
    }
  `;
  const checkSettings = mode => execFileSync(process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", settingsFixture],
    { env: { ...env, NEXUS_RESTORE_FIXTURE: mode }, timeout: 30000 });
  checkSettings("write");
  const launcher = ["--import", "tsx", "scripts/hosted.mjs"];
  run(launcher);
  server = spawn(process.execPath, [...launcher, "--start"], { env, stdio: "inherit" });
  const url = "http://127.0.0.1:" + port;
  assert.equal((await waitForServer(url)).status, 200);
  const hostname = new URL(env.APP_ORIGIN).hostname;
  const tlsKey = path.join(root, "tls.key");
  const tlsCert = path.join(root, "tls.crt");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=" + hostname, "-addext", "subjectAltName=DNS:" + hostname,
    "-keyout", tlsKey, "-out", tlsCert], { timeout: 30000 });
  const cert = fs.readFileSync(tlsCert);
  proxy = createHttpsServer({ key: fs.readFileSync(tlsKey), cert }, (request, response) => {
    const upstream = httpRequest(url + request.url, {
      method: request.method,
      headers: { ...request.headers, host: hostname, "x-forwarded-host": hostname, "x-forwarded-proto": "https" },
    }, result => {
      response.writeHead(result.statusCode, result.headers);
      result.pipe(response);
    });
    upstream.on("error", () => { response.writeHead(502); response.end(); });
    response.on("close", () => upstream.destroy());
    request.pipe(upstream);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const throughProxy = (route, { method = "GET", headers = {} } = {}) => new Promise((resolve, reject) => {
    const request = httpsRequest({
      host: "127.0.0.1", port: proxy.address().port, servername: hostname,
      path: route, method, ca: cert, headers: { host: hostname, ...headers },
      signal: AbortSignal.timeout(10000), agent: false,
    }, response => {
      response.setEncoding("utf8");
      let body = "";
      response.on("data", chunk => { body += chunk; });
      response.on("error", reject);
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    request.on("error", reject);
    request.end();
  });
  const ready = await throughProxy("/api/ready");
  assert.equal(ready.status, 200);
  assert.equal(JSON.parse(ready.body).status, "ready");
  assert.equal(ready.headers["cache-control"], "no-store");
  assert.equal((await throughProxy("/api/me")).status, 401);
  const foreign = await throughProxy("/api/customer-inbox", {
    method: "POST", headers: { Origin: "https://other.invalid" },
  });
  assert.equal(foreign.status, 403);
  assert.equal(JSON.parse(foreign.body).reason, "origin");
  const burst = await Promise.all(Array.from({ length: 16 }, () => throughProxy("/api/ready")));
  assert.ok(burst.every(result => result.status === 200));

  await stopServer();
  const backup = path.join(root, "backup");
  fs.mkdirSync(backup, { mode: 0o700 });
  const checkpoint = new DatabaseSync(dbFile);
  try { assert.equal(checkpoint.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get().busy, 0); }
  finally { checkpoint.close(); }
  fs.cpSync(path.dirname(dbFile), path.join(backup, "db"), { recursive: true });
  fs.cpSync(env.NEXUS_DATA_DIR, path.join(backup, "data"), { recursive: true });
  const restoreStarted = performance.now();
  const restored = path.join(root, "restored");
  fs.cpSync(backup, restored, { recursive: true });
  env.DATABASE_URL = "file:" + path.join(restored, "db", "workspace.sqlite");
  env.NEXUS_DATA_DIR = path.join(restored, "data");
  const restoredDb = new DatabaseSync(env.DATABASE_URL.slice(5), { readOnly: true });
  try {
    assert.equal(restoredDb.prepare('SELECT email FROM "User" WHERE id = ?').get("staging-restore")?.email, "restore@example.test");
  } finally { restoredDb.close(); }
  checkSettings("read");
  run(launcher);
  server = spawn(process.execPath, [...launcher, "--start"], { env, stdio: "inherit" });
  assert.equal((await waitForServer(url)).status, 200);
  assert.equal((await throughProxy("/api/ready")).status, 200);
  console.log(`PASS ${profile} restored SQLite and encrypted settings, HTTPS ready in ${Math.round(performance.now() - restoreStarted)} ms`);
  fs.renameSync(path.join(env.NEXUS_DATA_DIR, ".nexus-product"), path.join(root, "detached"));
  assert.equal((await throughProxy("/api/ready")).status, 503);
  console.log("PASS", profile, "hosted HTTPS, readiness, origin enforcement, probe burst and storage loss");
} finally {
  if (proxy?.listening) await new Promise(resolve => proxy.close(resolve));
  await stopServer();
  fs.rmSync(root, { recursive: true, force: true });
}
