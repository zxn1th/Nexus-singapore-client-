import fs from "node:fs";
import path from "node:path";
import { createPrivateKey } from "node:crypto";
import { exposedCredentials, clientFingerprint } from "./client-config.cjs";

export { email, hosted, identity, privatePath, secret, supplied };

const supplied = value => typeof value === "string" && value.length && value.trim() === value &&
  !/placeholder|change[-_ ]?me|replace[-_ ]?me|^demo-|^dummy|^your[-_]|^<.+>$/i.test(value);
const secret = value => supplied(value) && value.length >= 32 && new Set(value).size >= 10 && !/\s/.test(value);
const email = value => supplied(value) && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);

function hosted(origin) {
  try {
    const url = new URL(origin);
    return url.origin === origin && url.protocol === "https:" &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) &&
      !/(^|\.)(localhost|local|internal|test|invalid|example|example\.(com|org|net))$/.test(url.hostname);
  } catch { return false; }
}

function privatePath(file, directory = false, writable = true) {
  try {
    const out = name => path.relative(process.cwd(), name).startsWith(".." + path.sep);
    if (!path.isAbsolute(file) || !out(file) || !out(fs.realpathSync(file))) return false;
    const info = fs.lstatSync(file);
    if (!(directory ? info.isDirectory() : info.isFile()) || (process.platform !== "win32" && info.mode & 0o077)) return false;
    if (fs.existsSync(path.join(path.dirname(file), ".synthetic-only"))) return false;
    fs.accessSync(file, fs.constants.R_OK | (directory ? fs.constants.X_OK : 0) | (writable ? fs.constants.W_OK : 0));
    return true;
  } catch { return false; }
}

function identity(e) {
  try {
    const project = e.FIREBASE_PROJECT_ID, domain = e.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
    if (!supplied(project) || project !== e.NEXT_PUBLIC_FIREBASE_PROJECT_ID || !supplied(e.NEXT_PUBLIC_FIREBASE_API_KEY) ||
        e.FIREBASE_AUTH_EMULATOR_HOST || e.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL ||
        (e.NEXT_PUBLIC_FIREBASE_APP_ID && !supplied(e.NEXT_PUBLIC_FIREBASE_APP_ID)) ||
        (domain && (!supplied(domain) || !hosted("https://" + domain) ||
          (domain.endsWith(".firebaseapp.com") && domain !== project + ".firebaseapp.com")))) return false;
    let client = e.FIREBASE_CLIENT_EMAIL, key = e.FIREBASE_PRIVATE_KEY;
    if (e.FIREBASE_SERVICE_ACCOUNT_PATH) {
      const file = e.FIREBASE_SERVICE_ACCOUNT_PATH;
      if (client || key || !privatePath(file, false, false) || fs.statSync(file).size > 65536) return false;
      const account = JSON.parse(fs.readFileSync(file, "utf8"));
      if (account.project_id !== project) return false;
      client = account.client_email;
      key = account.private_key;
    }
    return email(client) && client.endsWith("@" + project + ".iam.gserviceaccount.com") &&
      createPrivateKey(key.replace(/\\n/g, "\n")).asymmetricKeyType === "rsa";
  } catch { return false; }
}

/** Validate without opening the database, contacting a provider or displaying a secret. */
export function hostedBlockers(e, builtClient) {
  const problems = [];
  const check = (ok, message) => { if (!ok) problems.push(message); };
  check(e.NODE_ENV === "production" && e.NEXUS_DESKTOP !== "1" && e.NEXUS_CASE_DEMO !== "1" &&
    !e.NEXUS_CASE_DEMO_PASSWORD && e.NEXUS_ALLOW_DETERMINISTIC !== "1" &&
    ![e.EXECUTION_LAB_ENABLED, e.NEXUS_DEMO_WORKFLOWS].some(flag => ["1", "true"].includes(flag)),
  "Use production mode with desktop, demo, simulated AI and native execution disabled.");
  check(hosted(e.APP_ORIGIN) && [e.APP_URL, e.NEXUS_APP_ORIGIN, e.NEXT_PUBLIC_APP_URL].every(
    value => !value || value === e.APP_ORIGIN), "Set APP_ORIGIN and matching application URLs to one HTTPS origin.");
  check(secret(e.SESSION_SECRET) && secret(e.NEXUS_CREDENTIAL_ENCRYPTION_KEY) &&
    e.SESSION_SECRET !== e.NEXUS_CREDENTIAL_ENCRYPTION_KEY, "Use independent session and credential encryption keys.");
  check(!exposedCredentials(e), "Remove credentials from public variables and rotate any exposed keys.");
  check(identity(e), "Verify the Firebase project, client and private service account with emulators disabled.");
  check(builtClient && builtClient === clientFingerprint(e), "Rebuild using the same NEXT_PUBLIC_ configuration as this runtime.");
  const file = /^file:(?!\/\/)([^?#]+)$/.exec(e.DATABASE_URL)?.[1];
  check(file && privatePath(file) && privatePath(path.dirname(file), true),
    "Mount an existing private SQLite database and its writable directory outside the release.");
  check(privatePath(e.NEXUS_DATA_DIR, true) && !e.NEXUS_AI_SETTINGS_PATH &&
    !e.NEXUS_SETUP_PROGRESS_DIR && !e.NEXUS_CHAT_READER_DIR,
    "Mount a private writable NEXUS_DATA_DIR outside the release. Remove per-store path overrides.");
  check(productStorage(e), "Bind dedicated private storage to this product with npm run bind:product before startup.");
  if ([e.NEXUS_WA_WORKSPACE, e.NEXUS_WA_ACCOUNT, e.NEXUS_WA_PHONE, e.NEXUS_WA_SECRET, e.NEXUS_WA_VERIFY].some(Boolean) ||
      e.NEXUS_WA_DRAFTS === "on") {
    check(supplied(e.NEXUS_WA_WORKSPACE) && /^\d{1,30}$/.test(e.NEXUS_WA_ACCOUNT) && /^\d{1,30}$/.test(e.NEXUS_WA_PHONE) &&
      secret(e.NEXUS_WA_SECRET) && secret(e.NEXUS_WA_VERIFY) && new Set([e.NEXUS_WA_SECRET, e.NEXUS_WA_VERIFY,
        e.SESSION_SECRET, e.NEXUS_CREDENTIAL_ENCRYPTION_KEY]).size === 4,
      "Configure one WhatsApp workspace, account and phone number ID with separate signing and verification secrets.");
  }
  const stripe = [e.STRIPE_SECRET_KEY, e.STRIPE_WEBHOOK_SECRET, e.STRIPE_PRICE_ID];
  const stripeMode = e.NEXUS_HOSTED_STRIPE_MODE ?? "live";
  check(stripeMode === "live" || stripeMode === "test", "Set NEXUS_HOSTED_STRIPE_MODE to live or test.");
  if (stripe.some(Boolean) || e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || stripeMode === "test") {
    const secretPrefix = stripeMode === "test" ? /^(sk|rk)_test_.+/ : /^(sk|rk)_live_.+/;
    const publicPrefix = stripeMode === "test" ? /^pk_test_.+/ : /^pk_live_.+/;
    check(stripe.every(supplied) && secretPrefix.test(stripe[0]) && /^whsec_.+/.test(stripe[1]) &&
      /^price_.+/.test(stripe[2]) && (!e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || publicPrefix.test(e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)),
    "Supply a complete Stripe configuration with keys matching the selected mode, or leave Stripe unset for manual subscriptions.");
  }
  if (e.RESEND_API_KEY || e.EMAIL_FROM) {
    check(supplied(e.RESEND_API_KEY) && /^re_.+/.test(e.RESEND_API_KEY) &&
      email(e.EMAIL_FROM?.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] || e.EMAIL_FROM),
    "Configure the billing email sender and Resend key together.");
  }
  check(e.NEXUS_IMMIGRATION !== "on",
    "The applicant workflow is limited to a separate sandbox. Run preflight:immigration there.");
  return problems;
}

// A separately built product must never silently adopt a different product's
// customers or OAuth tokens. Only the explicit provisioning command may bind it.
export function productStorage(e, bind = false) {
  const profile = e.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE || "core";
  if (!["core", "property", "site-safety", "commerce", "interior-design", "renovation", "car-workshop",
    "car-dealer", "insurance", "barber"].includes(profile)) return false;
  try {
    const db = /^file:(?!\/\/)([^?#]+)$/.exec(e.DATABASE_URL)?.[1];
    if (!privatePath(db) || fs.lstatSync(db).nlink !== 1) return false;
    const roots = new Set([path.dirname(db), e.NEXUS_DATA_DIR]);
    const unbound = [];
    for (const root of roots) {
      if (!privatePath(root, true)) return false;
      const file = path.join(root, ".nexus-product");
      if (!fs.lstatSync(file, { throwIfNoEntry: false })) {
        if (!bind) return false;
        unbound.push(file);
      } else if (!privatePath(file, false, false) || fs.readFileSync(file, "utf8").trim() !== profile) return false;
    }
    for (const file of unbound) fs.writeFileSync(file, profile + "\n", { flag: "wx", mode: 0o600 });
    return true;
  } catch { return false; }
}
