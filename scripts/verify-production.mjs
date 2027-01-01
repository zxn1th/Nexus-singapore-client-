// Isolated configuration checks. No real users, service keys or provider calls.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { hostedBlockers, productStorage } from "../lib/production/config.mjs";
import { clientFingerprint } from "../lib/production/client-config.cjs";
import { customerProduct } from "../lib/nexus/customer-work/products.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-release-test-"));
try {
  const data = path.join(root, "data");
  fs.mkdirSync(data, { mode: 0o700 });
  const db = path.join(root, "db.sqlite");
  fs.writeFileSync(db, "", { mode: 0o600 });
  const key = () => randomBytes(32).toString("hex");
  const env = {
    NODE_ENV: "production", APP_ORIGIN: "https://workforce.synthetic.sg",
    DATABASE_URL: "file:" + db, NEXUS_DATA_DIR: data, NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE: "core",
    SESSION_SECRET: key(), NEXUS_CREDENTIAL_ENCRYPTION_KEY: key(),
    FIREBASE_PROJECT_ID: "synthetic-id", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "synthetic-id",
    NEXT_PUBLIC_FIREBASE_API_KEY: key(), FIREBASE_CLIENT_EMAIL: "staff@synthetic-id.iam.gserviceaccount.com",
    FIREBASE_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
  };
  const fingerprint = clientFingerprint(env);
  assert.equal(productStorage(env), false);
  assert.ok(productStorage(env, true));
  assert.deepEqual(hostedBlockers(env, fingerprint), []);
  for (const profile of ["commerce","site-safety","property","interior-design","renovation","car-dealer","car-workshop","barber","insurance"]) {
    const other = { ...env, NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE: profile };
    assert.notEqual(customerProduct(profile).brand, customerProduct("core").brand);
    assert.ok(customerProduct(profile).speciality);
    assert.equal(productStorage(other, true), false);
    assert.ok(hostedBlockers(other, clientFingerprint(other)).length);
  }
  for (const change of [
    { NEXUS_WA_DRAFTS: "on" }, { NEXUS_WA_ACCOUNT: "123" }, { NEXUS_CASE_DEMO: "1" }, { NEXUS_DESKTOP: "1" }, { EXECUTION_LAB_ENABLED: "true" }, { NEXUS_IMMIGRATION: "on" },
    { APP_ORIGIN: "http://localhost" }, { APP_URL: "https://other.synthetic.sg" }, { SESSION_SECRET: "change-me" },
    { SESSION_SECRET: env.NEXUS_CREDENTIAL_ENCRYPTION_KEY }, { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "wrong" },
    { FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" }, { FIREBASE_PRIVATE_KEY: "broken" },
    { STRIPE_SECRET_KEY: "test" }, { EMAIL_FROM: "sender@synthetic.sg" }, { NEXUS_DATA_DIR: process.cwd() },
    { DATABASE_URL: "file:relative.db" }, { NEXT_PUBLIC_DEMO_SECRET: key() }, { NEXT_PUBLIC_ALIAS: env.SESSION_SECRET },
  ]) {
    const changed = { ...env, ...change };
    const problems = hostedBlockers(changed, clientFingerprint(changed));
    assert.ok(problems.length > 0, Object.keys(change)[0]);
    assert.ok(!problems.join(" ").includes(env.SESSION_SECRET));
  }
  const stripeTest = {
    ...env, NEXUS_HOSTED_STRIPE_MODE: "test", STRIPE_SECRET_KEY: "sk_test_synthetic",
    STRIPE_WEBHOOK_SECRET: "whsec_synthetic", STRIPE_PRICE_ID: "price_synthetic",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_synthetic",
  };
  assert.deepEqual(hostedBlockers(stripeTest, clientFingerprint(stripeTest)), []);
  for (const changes of [
    { NEXUS_HOSTED_STRIPE_MODE: undefined }, { NEXUS_HOSTED_STRIPE_MODE: "test", STRIPE_SECRET_KEY: "sk_live_synthetic" },
    { NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_synthetic" }, { STRIPE_WEBHOOK_SECRET: undefined },
  ]) {
    const changed = { ...stripeTest, ...changes };
    assert.ok(hostedBlockers(changed, clientFingerprint(changed)).some(problem => problem.includes("Stripe")));
  }
  assert.ok(hostedBlockers(env, "different-build").length);
  console.log("PASS hosted configuration, credential boundaries, public build identity and product storage isolation");
  process.env.NEXUS_DATA_DIR = data;
  process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY = env.NEXUS_CREDENTIAL_ENCRYPTION_KEY;
  delete process.env.NEXUS_AI_SETTINGS_PATH;
  const { getStoredSettings, saveStoredSettings } = await import("../lib/ai/store.ts");
  const settings = path.join(data, "nexus-ai-settings.json");
  const first = key(), second = key();
  saveStoredSettings("one", { provider: "gemini", apiKey: first });
  saveStoredSettings("two", { provider: "openai", apiKey: second });
  assert.equal(getStoredSettings("one").apiKey, first);
  const contents = () => fs.readFileSync(settings, "utf8");
  const original = contents();
  assert.ok(!original.includes(first) && !original.includes(second));
  if (process.platform !== "win32") assert.equal(fs.statSync(settings).mode & 0o077, 0);
  assert.throws(() => saveStoredSettings("two", { baseUrl: "https://other.synthetic.sg" }), /new key/);
  process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY = key();
  assert.throws(() => saveStoredSettings("one", { model: "new" }), /encryption key/);
  assert.equal(contents(), original);
  fs.writeFileSync(settings, "{");
  assert.throws(() => saveStoredSettings("one", {}), /backup/);
  assert.equal(contents(), "{");
  console.log("PASS private AI settings, distinct workspaces, key mismatch, unreadable file and provider change");
} finally { fs.rmSync(root, { recursive: true, force: true }); }
