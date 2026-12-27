import { TEST_DB_URL } from "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { preflight } from "./immigration-preflight.mjs";

const file = TEST_DB_URL.slice(5), dir = path.dirname(file);
const change = sql => {
  const db = new DatabaseSync(file);
  try { db.exec(sql); } finally { db.close(); }
};
change(`
  INSERT INTO User(id, firebaseUid, email, accessStatus, subscriptionStatus, subscriptionExpiresAt, updatedAt)
  VALUES ('staff','uid','staff@example.invalid','ACTIVE','ACTIVE',4102444800000,1);
  INSERT INTO Workspace(id,name,slug,type,ownerId,updatedAt) VALUES ('firm','Firm','firm','BUSINESS','staff',1);
  INSERT INTO WorkspaceMember(id,workspaceId,userId,role,updatedAt) VALUES ('m','firm','staff','ADMIN',1);
  INSERT INTO ImmigrationSettings(workspaceId,enabled,updatedBy,updatedAt) VALUES ('firm',1,'staff',1);
  PRAGMA journal_mode=WAL;
`);
const root = path.join(dir, "cases"), account = path.join(dir, "account.json");
fs.mkdirSync(root, {mode: 0o700});
const pem = generateKeyPairSync("rsa", {modulusLength: 2048}).privateKey.export({type: "pkcs8", format: "pem"});
fs.writeFileSync(account, JSON.stringify({
  project_id: "sandbox-firm", client_email: "staff@sandbox-firm.iam.gserviceaccount.com", private_key: pem,
}), {mode: 0o600});
const scan = path.join(dir, process.platform === "win32" ? "clamscan.exe" : "clamscan");
fs.writeFileSync(scan, "#!/bin/sh\nexit 99\n", {mode: 0o700});
const key = () => randomBytes(32).toString("hex");
const env = {
  PATH: dir, NODE_ENV: "production", DATABASE_URL: TEST_DB_URL,
  NEXUS_IMMIGRATION: "on", NEXUS_CASE_REMOTE: "on", NEXUS_CASE_ORIGIN: "https://pilot.sandbox-firm.sg",
  NEXUS_CASE_SCANNER: "clamav", NEXUS_CASE_ROOT: root, NEXUS_CASE_STORAGE: "local",
  SESSION_SECRET: key(), NEXUS_CREDENTIAL_ENCRYPTION_KEY: key(),
  FIREBASE_PROJECT_ID: "sandbox-firm", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "sandbox-firm",
  NEXT_PUBLIC_FIREBASE_API_KEY: key(), FIREBASE_SERVICE_ACCOUNT_PATH: account,
  NEXUS_CASE_DELIVERY: "whatsapp-sandbox", NEXUS_CASE_WA_WORKSPACE: "firm", NEXUS_CASE_WA_ACCOUNT: "30001",
  NEXUS_CASE_WA_PHONE: "30002", NEXUS_CASE_WA_RECIPIENT: "+6590000000", NEXUS_CASE_WA_TOKEN: key(),
  NEXUS_CASE_WA_VERSION: "v1.0", NEXUS_CASE_WA_TEMPLATE: "sandbox_document", NEXUS_CASE_WA_LANGUAGE: "en",
  NEXUS_CASE_WA_SECRET: key(), NEXUS_CASE_WA_VERIFY: key(), NEXUS_CASE_WA_CONSENT: "approved-test-template",
};
const blocked = async (changes, reason) => {
  const {blockers} = await preflight({...env, ...changes});
  assert.match(blockers.join(" "), reason);
};
const cli = (changes, code) => {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/immigration-preflight.mjs"], {
    env: {...env, ...changes}, encoding: "utf8", timeout: 60000,
  });
  const output = result.stdout + result.stderr;
  for (const value of [dir, env.NEXUS_CASE_WA_RECIPIENT, env.NEXUS_CASE_WA_TOKEN, env.SESSION_SECRET,
    env.NEXUS_CASE_ORIGIN, "PRIVATE KEY", "staff@example.invalid", "PRIVATE_INPUT"]) assert.ok(!output.includes(value));
  assert.equal(result.status, code);
  assert.match(output, /Real applicant use remains BLOCKED/);
  assert.equal(output.includes("Static sandbox checks passed"), code === 0);
};

const files = fs.readdirSync(dir), before = fs.readFileSync(file);
assert.deepEqual(await preflight(env), {blockers: [], billing: false, receipts: false});
cli({}, 0);
cli({DATABASE_URL: "file:" + path.join(dir, "PRIVATE_INPUT"), NEXUS_CASE_ORIGIN: "PRIVATE_INPUT"}, 1);
assert.deepEqual(fs.readdirSync(dir), files, "no database creation or sidecars");
assert.deepEqual(fs.readFileSync(file), before);
assert.deepEqual(fs.readdirSync(root), []);

for (const origin of ["http://public.sg", "https://localhost", "https://127.0.0.1", "https://cases.example",
  "https://a:b@site.sg", "https://site.sg/", "https://site.sg/path"]) await blocked({NEXUS_CASE_ORIGIN: origin}, /HTTPS/);
await blocked({NEXUS_CASE_DEMO: "1"}, /production/);
await blocked({FIREBASE_AUTH_EMULATOR_HOST: "localhost:9099"}, /Firebase/);
await blocked({FIREBASE_PROJECT_ID: "other"}, /Firebase/);
await blocked({NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "other.firebaseapp.com"}, /Firebase/);
await blocked({FIREBASE_SERVICE_ACCOUNT_PATH: file}, /Firebase/);
await blocked({NEXT_PUBLIC_SOME_VALUE: env.NEXUS_CASE_WA_TOKEN}, /exposed/);
await blocked({SESSION_SECRET: env.NEXUS_CREDENTIAL_ENCRYPTION_KEY}, /separate/);
await blocked({NEXUS_CASE_SCANNER: "fixture"}, /clamscan/);
await blocked({PATH: root}, /clamscan/);
await blocked({NEXUS_CASE_ROOT: process.cwd()}, /CASE_ROOT/);
await blocked({NEXUS_CASE_DELIVERY: "inbox"}, /WhatsApp/);
await blocked({NEXUS_CASE_WA_CONSENT: ""}, /WhatsApp/);
await blocked({NEXUS_CASE_PREFLIGHT_WORKSPACE: "another"}, /WhatsApp/);
await blocked({NEXUS_CASE_STORAGE: "drive"}, /drive.file/);
await blocked({STRIPE_SECRET_KEY: "sk_test_placeholder"}, /Stripe/);
await blocked({RESEND_API_KEY: "re_placeholder"}, /Resend/);
const extra = {
  NEXUS_CASE_STORAGE: "drive", NEXUS_CASE_DRIVE_CONSENT: "drive.file", NEXUS_CASE_DRIVE_WORKSPACE: "firm",
  NEXUS_CASE_DRIVE_ROOT: "folder", NEXUS_CASE_DRIVE_OWNER: "owner@sandbox-firm.sg", NEXUS_CASE_DRIVE_TOKEN: key(),
  STRIPE_SECRET_KEY: "sk_test_" + key(), STRIPE_WEBHOOK_SECRET: "whsec_" + key(), STRIPE_PRICE_ID: "price_" + key(),
  RESEND_API_KEY: "re_" + key(), EMAIL_FROM: "Billing <billing@sandbox-firm.sg>",
};
assert.deepEqual(await preflight({...env, ...extra}), {blockers: [], billing: true, receipts: true});
await blocked({...extra, NEXUS_CASE_DRIVE_WORKSPACE: "other"}, /drive.file/);
await blocked({...extra, STRIPE_SECRET_KEY: "sk_live_" + key()}, /Stripe/);
const writer = new DatabaseSync(file);
try {
  writer.exec("UPDATE User SET subscriptionExpiresAt=1");
  await blocked({}, /checkpointed/);
} finally { writer.close(); }
await blocked({}, /subscription/);
change("UPDATE User SET trialEndsAt=4102444800000");
assert.deepEqual((await preflight(env)).blockers, []);
change("UPDATE ImmigrationSettings SET enabled=0");
await blocked({}, /workspace/);
change("DELETE FROM _prisma_migrations");
await blocked({}, /migrations/);
console.log("PASS · offline sandbox checks, private output, no database changes, isolation, provider configuration and access gates");
