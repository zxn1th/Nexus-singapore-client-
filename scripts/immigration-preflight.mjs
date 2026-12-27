// Offline, hosted sandbox only. Run with the service's environment and all writers stopped.
import fs from "node:fs";
import path from "node:path";
import { createPrivateKey } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { databaseReady } from "../lib/auth/readiness.ts";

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

function scanner(searchPath = "") {
  return searchPath.split(path.delimiter).some(dir => {
    if (!path.isAbsolute(dir)) return false;
    const file = path.join(dir, process.platform === "win32" ? "clamscan.exe" : "clamscan");
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
    } catch { return false; }
  });
}

async function workspaceCheck(url, workspace) {
  let db;
  try {
    const file = /^file:(?!\/\/)([^?#]+)$/.exec(url)?.[1];
    if (!file || !privatePath(file) || !privatePath(path.dirname(file), true))
      return "Use an existing private absolute DATABASE_URL and directory outside the release.";
    // A normal read-only connection can create WAL sidecars. Immutable mode requires a clean snapshot.
    if (["-wal", "-journal"].some(ext => fs.existsSync(file + ext) && fs.statSync(file + ext).size))
      return "Stop writers and provide a checkpointed database without pending journals.";
    db = new DatabaseSync(pathToFileURL(file).href + "?immutable=1", {readOnly: true});
    if (!await databaseReady({$queryRaw: ([sql]) => db.prepare(sql).all()}))
      return "Verify the shipped migrations and local auth schema on this database.";
    const admins = db.prepare(`
      SELECT u.accessStatus, u.subscriptionStatus, u.subscriptionExpiresAt, u.trialEndsAt
      FROM Workspace w JOIN ImmigrationSettings i ON i.workspaceId=w.id
      JOIN WorkspaceMember m ON m.workspaceId=w.id JOIN User u ON u.id=m.userId
      WHERE w.id=? AND w.type='BUSINESS' AND w.status='ACTIVE' AND i.enabled=1
        AND m.status='ACTIVE' AND m.role IN ('OWNER','ADMIN') AND u.accountStatus='ACTIVE'
    `).all(workspace || "");
    const { evaluateSubscription } = await import("../lib/auth/subscription.ts");
    if (!admins.some(user => evaluateSubscription(user).isAllowed))
      return "Confirm the enabled business workspace and an active owner/admin with current subscription or trial.";
  } catch { return "Could not verify the database and workspace read-only."; }
  finally { db?.close(); }
}

export async function preflight(e) {
  const blockers = [];
  const check = (condition, issue) => { if (!condition) blockers.push(issue); };
  check(e.NODE_ENV === "production" && e.NEXUS_IMMIGRATION === "on" && e.NEXUS_CASE_REMOTE === "on" &&
    e.NEXUS_CASE_DEMO !== "1" && e.NEXUS_DESKTOP !== "1" && !e.NEXUS_CASE_DEMO_PASSWORD,
  "Use production with immigration and remote mode on, desktop and demo off.");
  check(hosted(e.NEXUS_CASE_ORIGIN) && [e.APP_ORIGIN, e.APP_URL, e.NEXT_PUBLIC_APP_URL].every(
    value => !value || value === e.NEXUS_CASE_ORIGIN), "Set an exact HTTPS NEXUS_CASE_ORIGIN and matching app origins.");
  check(secret(e.SESSION_SECRET) && secret(e.NEXUS_CREDENTIAL_ENCRYPTION_KEY) &&
    e.SESSION_SECRET !== e.NEXUS_CREDENTIAL_ENCRYPTION_KEY, "Use separate strong session and credential encryption secrets.");
  const privateValues = [e.SESSION_SECRET, e.NEXUS_CREDENTIAL_ENCRYPTION_KEY, e.FIREBASE_PRIVATE_KEY,
    e.STRIPE_SECRET_KEY, e.STRIPE_WEBHOOK_SECRET, e.RESEND_API_KEY, e.NEXUS_CASE_DRIVE_TOKEN,
    e.NEXUS_CASE_WA_TOKEN, e.NEXUS_CASE_WA_SECRET, e.NEXUS_CASE_WA_VERIFY].filter(Boolean);
  check(!Object.entries(e).some(([name, value]) => name.startsWith("NEXT_PUBLIC_") && value &&
    (privateValues.includes(value) || /_(SECRET|PRIVATE_KEY|TOKEN|ENCRYPTION_KEY)$/.test(name))),
  "Remove exposed credentials from public build variables and rotate affected secrets.");
  check(identity(e), "Verify hosted Firebase client and matching private service account, with emulators off.");
  check(privatePath(e.NEXUS_CASE_ROOT, true), "Provide a private writable NEXUS_CASE_ROOT outside the release.");
  check(e.NEXUS_CASE_SCANNER === "clamav" && scanner(e.PATH), "Configure clamav and install executable clamscan on PATH.");

  const workspace = e.NEXUS_CASE_PREFLIGHT_WORKSPACE || e.NEXUS_CASE_WA_WORKSPACE;
  const dbIssue = await workspaceCheck(e.DATABASE_URL, workspace);
  if (dbIssue) blockers.push(dbIssue);
  const storage = e.NEXUS_CASE_STORAGE ?? "local";
  check(storage === "local" || (storage === "drive" && e.NEXUS_CASE_DRIVE_CONSENT === "drive.file" &&
    workspace && e.NEXUS_CASE_DRIVE_WORKSPACE === workspace && email(e.NEXUS_CASE_DRIVE_OWNER) &&
    /^[A-Za-z0-9_-]{3,200}$/.test(e.NEXUS_CASE_DRIVE_ROOT || "") && supplied(e.NEXUS_CASE_DRIVE_TOKEN)),
  "Select local storage or a complete dedicated drive.file grant for this workspace.");
  check(e.NEXUS_CASE_DELIVERY === "whatsapp-sandbox" && e.NEXUS_CASE_WA_CONSENT === "approved-test-template" &&
    supplied(workspace) && e.NEXUS_CASE_WA_WORKSPACE === workspace && /^\d+$/.test(e.NEXUS_CASE_WA_ACCOUNT) &&
    /^\d+$/.test(e.NEXUS_CASE_WA_PHONE) && /^\+[1-9]\d{7,14}$/.test(e.NEXUS_CASE_WA_RECIPIENT) &&
    /^v\d+\.\d+$/.test(e.NEXUS_CASE_WA_VERSION) &&
    ["TOKEN","TEMPLATE","LANGUAGE","SECRET","VERIFY"].every(name => supplied(e["NEXUS_CASE_WA_" + name])),
  "Configure the approved WhatsApp sandbox, workspace, test recipient, template and callback credentials.");

  const stripe = [e.STRIPE_SECRET_KEY, e.STRIPE_WEBHOOK_SECRET, e.STRIPE_PRICE_ID];
  const billing = stripe.some(Boolean) || Boolean(e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
  if (billing) check(stripe.every(supplied) && /^sk_test_.+/.test(stripe[0]) && /^whsec_.+/.test(stripe[1]) &&
    /^price_.+/.test(stripe[2]) && (!e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
      (supplied(e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) && /^pk_test_.+/.test(e.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY))),
  "Remove Stripe settings for manual subscriptions or supply the complete Stripe test configuration.");
  const receipts = Boolean(e.RESEND_API_KEY || e.EMAIL_FROM);
  if (receipts) check(supplied(e.RESEND_API_KEY) && /^re_.+/.test(e.RESEND_API_KEY) &&
    email(e.EMAIL_FROM?.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] || e.EMAIL_FROM),
  "Check Resend key and explicit billing sender address or unset both.");
  return { blockers, billing, receipts };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log("Offline hosted sandbox configuration only. Real applicant use remains BLOCKED.");
  try {
    const { blockers, billing, receipts } = await preflight({...process.env});
    console.log(billing ? "Stripe settings supplied." : "Manual subscriptions only.",
      receipts ? "Billing email settings supplied." : "Billing emails disabled.", "Applicant email delivery unavailable.");
    for (const issue of blockers) console.error("BLOCKED", issue);
    if (blockers.length) process.exitCode = 1;
    else console.log("Static sandbox checks passed. No providers contacted or credentials authenticated.");
  } catch {
    console.error("BLOCKED Unable to finish offline checks.");
    process.exitCode = 1;
  }
  console.log("Operator verification required for HTTPS, verified sign-in and revocation, billing, storage isolation, fresh scans, signed delivery callbacks and backup restore.");
  console.log("Separate approval required for consultant checklist and walkthrough, licensed install, privacy, retention, deletion and incident handling.");
}
