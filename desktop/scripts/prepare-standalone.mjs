#!/usr/bin/env node
/**
 * Prepares .next/standalone for packaging:
 *   1. copies public/, .next/static and prisma/migrations + schema.prisma into the standalone tree
 *   2. removes settings, user data and generated caches from the output bundle
 *   3. scans every text file for the values of the local .env and for well-known secret patterns
 *   4. writes nexus-desktop-build.json (build id, app version, commit, time)
 *   5. writes nexus-bundle-manifest.json last: the path and size of every file that ships
 * Exits non-zero if a secret or a forbidden file is found, so a leak can never be packaged.
 */
import fs from "node:fs";
import path from "node:path";
import { buildIdentity } from "../../scripts/build-identity.cjs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const { MANIFEST_FILE, writeManifest } = createRequire(import.meta.url)("../lib/bundle-manifest.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const standalone = path.join(root, ".next", "standalone");

const BINARY_EXT = new Set([".node", ".dll", ".so", ".dylib", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".wasm", ".exe", ".zip", ".gz", ".br", ".pdf", ".mp4", ".db"]);
const MAX_SCAN_BYTES = 40 * 1024 * 1024;
// Non-secret identifiers that legitimately appear in the bundle (project id, contact email, URLs).
const PUBLIC_KEYS = new Set(["DATABASE_URL", "FIREBASE_PROJECT_ID", "NEXUS_ADMIN_EMAIL", "APP_ORIGIN", "APP_URL", "EMAIL_FROM"]);
// UI example strings such as placeholder:"GOCSPX-xxxxxxxx" are not credentials.
const PLACEHOLDER_CONTEXT = /placeholder\s*[:=]\s*["'`]$/;
const PATTERNS = [
  { name: "private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----(?:\s|\\n|\\r)*[A-Za-z0-9+/=]{40,}/ },
  { name: "Anthropic key", re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "OpenAI key", re: /sk-(?:proj-)?[A-Za-z0-9]{32,}/ },
  { name: "OpenRouter key", re: /sk-or-v1-[a-f0-9]{40,}/ },
  { name: "Stripe live key", re: /sk_live_[A-Za-z0-9]{16,}/ },
  { name: "Stripe webhook secret", re: /whsec_[A-Za-z0-9]{24,}/ },
  { name: "GitHub token", re: /gh[pousr]_[A-Za-z0-9]{30,}/ },
  { name: "AWS access key", re: /AKIA[0-9A-Z]{16}/ },
  { name: "Slack token", re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: "Google OAuth client secret", re: /GOCSPX-[A-Za-z0-9_-]{20,}/ },
];

function fail(message) {
  console.error(`\n[prepare] FAILED: ${message}`);
  process.exit(1);
}

function copyDir(from, to, skip = () => false) {
  fs.cpSync(from, to, { recursive: true, filter: (src) => !skip(path.relative(from, src).split(path.sep).join("/")) });
}

function removeIfExists(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    return true;
  }
  return false;
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

function loadLocalEnvValues() {
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) return [];
  const values = [];
  const publicValues = new Set();
  for (const raw of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (key.startsWith("NEXT_PUBLIC_")) {
      publicValues.add(value); // public by design, inlined into the client bundle
      continue;
    }
    if (PUBLIC_KEYS.has(key) || /^NEXUS_SUBSCRIPTION_/.test(key)) continue;
    if (value.length < 12) continue;
    if (/placeholder/i.test(value) || /^https?:\/\//.test(value) || /^file:/.test(value) || /^(true|false)$/i.test(value)) continue;
    values.push({ key, value });
  }
  return values.filter(({ value }) => !publicValues.has(value));
}

function mask(value) {
  return `${value.length} characters redacted`;
}

// ---------------------------------------------------------------------------------------------
if (!fs.existsSync(path.join(standalone, "server.js"))) {
  fail(`${standalone}/server.js not found. Run "npm run build" first (next.config.ts has output: "standalone").`);
}

const { commit, sourceId } = buildIdentity(root);
const buildId = fs.readFileSync(path.join(standalone, ".next", "BUILD_ID"), "utf8").trim();
if (!buildId.startsWith(sourceId + "-")) fail("Stale standalone server. Run npm run build with this source before packaging.");
console.log("[prepare] copying public/ and .next/static into the standalone tree");
copyDir(path.join(root, "public"), path.join(standalone, "public"), (rel) => rel.startsWith("artifacts/"));
copyDir(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"));
// The desktop app migrates the user's database from these at every launch. Next's file tracing only
// picked them up by accident (through a path the AI settings store builds), so copy them explicitly.
console.log("[prepare] copying prisma/migrations and schema.prisma into the standalone tree");
copyDir(path.join(root, "prisma", "migrations"), path.join(standalone, "prisma", "migrations"));
fs.copyFileSync(path.join(root, "prisma", "schema.prisma"), path.join(standalone, "prisma", "schema.prisma"));

// The parser starts its own Node Worker outside the webpack bundle. Include the
// package metadata and lazy PDF decoders even when Next traces only its entrypoint.
const worker = "lib/nexus/immigration/evidence/parse-worker.mjs";
fs.mkdirSync(path.dirname(path.join(standalone, worker)), { recursive: true });
fs.copyFileSync(path.join(root, worker), path.join(standalone, worker));
const unpdf = path.join("node_modules", "unpdf");
copyDir(path.join(root, unpdf, "dist"), path.join(standalone, unpdf, "dist"));
for (const file of ["package.json", "LICENSE"]) {
  fs.copyFileSync(path.join(root, unpdf, file), path.join(standalone, unpdf, file));
}

console.log("[prepare] removing files that must not ship");
const removed = [];
removeIfExists(path.join(standalone, "nexus-oauth.json"));
for (const entry of fs.readdirSync(standalone)) {
  if (/^\.env(\..*)?$/.test(entry) && removeIfExists(path.join(standalone, entry))) removed.push(entry);
}
const prismaDir = path.join(standalone, "prisma");
if (fs.existsSync(prismaDir)) {
  for (const entry of fs.readdirSync(prismaDir)) {
    if ((/\.db(-[a-z]+)?$/.test(entry) || /ai-settings.*\.json$/.test(entry)) && removeIfExists(path.join(prismaDir, entry))) removed.push(`prisma/${entry}`);
  }
}
if (removeIfExists(path.join(standalone, "data"))) removed.push("data/");
if (removeIfExists(path.join(standalone, "public", "artifacts"))) removed.push("public/artifacts/");
if (removeIfExists(path.join(standalone, ".next", "cache"))) removed.push(".next/cache/");
fs.mkdirSync(path.join(standalone, "data", "second-brain"), { recursive: true });
fs.mkdirSync(path.join(standalone, "data", "artifacts"), { recursive: true });
removeIfExists(path.join(standalone, "nexus-desktop-build.json"));
removeIfExists(path.join(standalone, MANIFEST_FILE));
console.log(removed.length ? `[prepare] removed: ${removed.join(", ")}` : "[prepare] nothing to remove");

console.log("[prepare] scanning bundle for secrets");
const envValues = loadLocalEnvValues();
console.log(`[prepare] ${envValues.length} local .env value(s) will be searched for (values are never printed)`);
const findings = [];
let scanned = 0;
let totalBytes = 0;
for (const file of walk(standalone)) {
  const rel = path.relative(standalone, file).split(path.sep).join("/");
  const stat = fs.statSync(file);
  totalBytes += stat.size;
  if (/(^|\/)\.env(\..*)?$/.test(rel) || /\.db(-[a-z]+)?$/.test(rel) || /service-account.*\.json$/.test(rel)) {
    findings.push(`${rel}: forbidden file`);
    continue;
  }
  if (BINARY_EXT.has(path.extname(rel).toLowerCase()) || stat.size > MAX_SCAN_BYTES) continue;
  const text = fs.readFileSync(file, "latin1");
  scanned += 1;
  for (const { key, value } of envValues) {
    if (text.includes(value)) findings.push(`${rel}: contains the value of ${key} (${mask(value)})`);
  }
  for (const { name, re } of PATTERNS) {
    for (const match of text.matchAll(new RegExp(re.source, "g"))) {
      const before = text.slice(Math.max(0, match.index - 20), match.index);
      if (PLACEHOLDER_CONTEXT.test(before)) continue;
      const body = match[0].replace(/^[A-Za-z_-]+[-_]/, "");
      if (new Set(body).size <= 4) continue; // xxxxxxxx / 00000000 style examples
      findings.push(`${rel}: ${name} pattern (${mask(match[0])})`);
    }
  }
}
console.log(`[prepare] scanned ${scanned} text files, bundle size ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);
if (findings.length) {
  for (const f of findings) console.error(`  - ${f}`);
  fail(`${findings.length} finding(s). Nothing was packaged.`);
}

const buildInfo = {
  buildId,
  sourceId,
  nextVersion: JSON.parse(fs.readFileSync(path.join(standalone, "node_modules/next/package.json"), "utf8")).version,
  appVersion: JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version,
  desktopVersion: JSON.parse(fs.readFileSync(path.join(root, "desktop", "package.json"), "utf8")).version,
  commit,
  builtAt: new Date().toISOString(),
  builtOn: `${process.platform}-${process.arch} node ${process.version}`,
  bundleBytes: totalBytes,
  // Tells the desktop app this bundle comes with a file list, so a missing list means "still installing".
  manifest: MANIFEST_FILE,
};
fs.writeFileSync(path.join(standalone, "nexus-desktop-build.json"), JSON.stringify(buildInfo, null, 2));

// OAuth credentials must be configured at run time. No secret-bearing
// configuration may be written after the distribution scan.
// Last step, so the list describes the final tree: every file that ships, with its size. The
// desktop app checks the installed bundle and its own runtime copy against it at every launch.
const manifest = writeManifest(standalone, { buildId: buildInfo.buildId });
console.log(`[prepare] file list: ${manifest.fileCount} files, ${(manifest.totalBytes / 1024 / 1024).toFixed(1)} MB (${MANIFEST_FILE})`);
console.log(`[prepare] OK build ${buildInfo.buildId} app ${buildInfo.appVersion} commit ${commit}`);
