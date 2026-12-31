// Exercise the actual hosted launcher after a specialist CI build. Never inherit live credentials.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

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
  const launcher = ["--import", "tsx", "scripts/hosted.mjs"];
  run(launcher);
  server = spawn(process.execPath, [...launcher, "--start"], { env, stdio: "inherit" });
  const url = "http://127.0.0.1:" + port;
  let response;
  for (let i = 0; i < 120; i++) {
    assert.equal(server.exitCode, null, "Hosted launcher exited before readiness");
    try {
      response = await fetch(url + "/api/ready", { signal: AbortSignal.timeout(10000) });
      break;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
      await delay(250);
    }
  }
  assert.equal(response?.status, 200);
  assert.equal((await response.json()).status, "ready");
  const foreign = await fetch(url + "/api/customer-inbox", {
    method: "POST", headers: { Origin: "https://other.invalid" }, signal: AbortSignal.timeout(10000),
  });
  assert.equal(foreign.status, 403);
  assert.equal((await foreign.json()).reason, "origin");
  fs.renameSync(path.join(env.NEXUS_DATA_DIR, ".nexus-product"), path.join(root, "detached"));
  assert.equal((await fetch(url + "/api/ready", { signal: AbortSignal.timeout(10000) })).status, 503);
  console.log("PASS", profile, "hosted launch, readiness, origin enforcement and storage loss");
} finally {
  if (server && server.exitCode === null && !server.signalCode) {
    const closed = once(server, "close");
    server.kill("SIGKILL");
    await closed;
  }
  fs.rmSync(root, { recursive: true, force: true });
}
