/**
 * Validate the archive actually written, plus the app.asar and standalone
 * resources that enter each platform installer. Never print matched values.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { parseEnv } from "node:util";
import { tsImport } from "tsx/esm/api";
import asar from "@electron/asar";

const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----(?:\s|\\n|\\r)*[A-Za-z0-9+/=]{40,}/,
  /\b(?:sk-ant-|sk-proj-|sk-or-v1-|sk_live_|whsec_|gh[pousr]_|github_pat_|GOCSPX-|ya29\.|xox[baprs]-)[a-zA-Z0-9_-]{20,}/,
  /\b(?:AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{32,})\b/,
  /(?:^|\n)\s*(?:NEXUS_CASE_DRIVE_TOKEN|NEXUS_WA_SECRET|NEXUS_WA_VERIFY|NEXUS_CREDENTIAL_ENCRYPTION_KEY|SESSION_SECRET|FIREBASE_PRIVATE_KEY|GOOGLE_CONNECTOR_CLIENT_SECRET)\s*=\s*["']?[a-zA-Z0-9_./+-]{24,}/,
];
// Exact token-shaped strings used by existing redaction tests. These
// exceptions apply only to the named source tests, never compiled output.
const redactionFixtures = {
  "scripts/verify-auto-update.mjs": ["11c87ceb61a397b751c04678f17772fd32a9e712f3ef0c2760c5ab937a18b1ff"],
  "scripts/verify-connector-security.mjs": [
    "3a5d58a97b8b851f7a2461d8f833953fb8ac95185ffefc2e26468a238da47a39",
    "b18b58f396e0484c9ccd8b92f441b51e9324ead4548fc26dac2eabd358dd8f48",
  ],
  "scripts/verify-llm-engine.mjs": [
    "9fc590d3cf7be3dc07e0aa63b13651cfc66a9dc91e4d7b89dbc206e6406d17d2",
    "fb23910ccc43d28f5bdfb74e8e0d0bb1ac07577d0a909d369fd0bba581e93fc8",
  ],
  "scripts/verify-memory.mjs": ["87e62d1a751a8b71de2dcf9e5d19e3e773e76ec05434806fa01bae550766ed69"],
  "scripts/verify-setup-guide.mjs": [
    "d9e02d88506b7380307766741170a9e577d6f69ce0c8312889aeb35fd802437f",
    "8457f77b3bb4883105daa765c373806190b26fceacfc5c7850f7afa17cedfdbd",
  ],
};
const sourceDirs = new Set([".github", "app", "build", "components", "db", "desktop", "docs", "drizzle",
  "examples", "hooks", "lib", "prisma", "public", "scripts", "tests", "vendor"]);
const sourceFiles = new Set([".env.example", ".gitignore", ".npmrc", "START-NEXUS-WORKFORCE.cmd", "firebase.json",
  "tsconfig.json", "components.json", "package.json", "package-lock.json", "desktop/package.json", "desktop/package-lock.json",
  "drizzle/meta/_journal.json",
  "docs/immigration-pilot/ICA-PR-EP-REVIEW.json", "docs/immigration-pilot/KSK-TEMPLATE-EXAMPLE.json",
  "build/sites-vite-plugin.LICENSE", "desktop/build/icon.png"]);
const normalize = name => name.replaceAll("\\", "/");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function privateName(name) {
  return /(?:^|\/)(?:\.env(?:\..*)?|[^/]*\.env|secrets\.enc|nexus-oauth\.json|[^/]*ai-settings[^/]*\.json|[^/]*service[-_]?account[^/]*\.json|credentials\.json|[^/]*\.(?:pem|key|p12|pfx|db|sqlite3?|log)(?:-[a-z]+)?)$/i.test(name) ||
    /(?:^|\/)(?:case-files|drive-ids|quarantine|firebase-export|private-uploads|test-results|playwright-report|\.next-demo|\.next-auth-test|\.next-preview|\.git|\.codex|\.claude)(?:\/|$)/i.test(name) ||
    /^(?:nexus-app\/)?(?:data|public\/artifacts)(?:\/|$)/i.test(name);
}

/** Exclude unrecognized runtime files even in snapshots without a .git directory. */
export function sourcePath(relative, directory = false) {
  const name = normalize(relative);
  if (name === ".env.example") return true;
  // Next regenerates this file with imports specific to the local build directory.
  if (name === "next-env.d.ts") return false;
  if (privateName(name) || /(?:^|\/)(?:node_modules|\.next[^/]*|dist|dist-release|coverage|out|\.cache|\.DS_Store|\.wrangler)(?:\/|$)/.test(name)) return false;
  if (directory || name.includes("/")) {
    if (!sourceDirs.has(name.split("/")[0])) return false;
    if (directory) return true;
  }
  return sourceFiles.has(name) || /(?:^|\/)LICENSE$|\.(?:[cm]?js|ts|tsx|md|sql|prisma|toml|css|svg|html|yml|yaml|sh|ps1|cmd)$/.test(name);
}

export function knownSecrets(root) {
  const lists = [process.env];
  for (const name of fs.readdirSync(root)) {
    if (!/^\.env(?:\..+)?$/.test(name) || name === ".env.example") continue;
    const filename = path.join(root, name);
    const stat = fs.lstatSync(filename);
    if (stat.isFile()) lists.push(parseEnv(fs.readFileSync(filename, "utf8")));
  }
  const values = new Set();
  for (const env of lists) {
    for (const [key, value] of Object.entries(env)) {
      if (key.startsWith("NEXT_PUBLIC_") || !value || value.length < 12) continue;
      if (/^(?:NEXUS_DISTRIBUTION_SENTINEL|NEXUS_CASE_WA_VERIFY|NEXUS_WA_VERIFY|SESSION_SECRET|JWT_SECRET|ENCRYPTION_SECRET|(?:NEXUS|GOOGLE|FIREBASE|STRIPE|MICROSOFT|OPENAI|ANTHROPIC|WHATSAPP|META|XERO)_[A-Z0-9_]*(?:SECRET|TOKEN|KEY|PASSWORD))$/.test(key)) {
        values.add(value);
      }
    }
  }
  return [...values];
}

export function checkBytes(name, bytes, secrets = [], source = false) {
  const relative = normalize(name);
  if (!relative || relative.startsWith("/") || relative.split("/").some(part => !part || part === "." || part === "..") ||
      (privateName(relative) && !(source && relative === ".env.example"))) {
    throw new Error("Private or unsafe distribution path detected.");
  }
  if (bytes.subarray(0, 16).toString("latin1") === "SQLite format 3\0" || secrets.some(value => bytes.includes(value))) {
    throw new Error("Private data or a configured secret was found in the distribution.");
  }
  const text = bytes.toString("latin1");
  for (const pattern of secretPatterns) {
    for (const match of text.matchAll(new RegExp(pattern, "g"))) {
      const body = match[0].replace(/^[A-Za-z_-]+[-_]/, "");
      if (/^x{16,}$/i.test(body) || /^xox[baprs]-[0-9]{9}-x{20}$/i.test(match[0])) continue;
      if (source && redactionFixtures[relative]?.includes(hash(match[0]))) continue;
      throw new Error("Credential-like content detected in " + relative);
    }
  }
}

export function sourceManifest(root, secrets) {
  const manifest = new Map();
  function visit(relative) {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const name = relative ? relative + "/" + entry.name : entry.name;
      if (entry.isSymbolicLink() || !sourcePath(name, entry.isDirectory())) continue;
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) {
        const bytes = fs.readFileSync(path.join(root, name));
        checkBytes(name, bytes, secrets, true);
        manifest.set(name, hash(bytes));
      }
    }
  }
  visit("");
  return manifest;
}

export async function auditSourceZip(file, secrets, expected) {
  const { listZip, readZipEntry } = await tsImport("../lib/nexus/chat-reader/zip.ts", import.meta.url);
  const seen = new Set();
  for (const entry of listZip(file)) {
    const { name } = entry;
    if (!sourcePath(name) || seen.has(name.toLowerCase())) throw new Error("Unknown or duplicate archive entry.");
    const bytes = readZipEntry(file, entry, 64 * 1024 * 1024);
    checkBytes(name, bytes, secrets, true);
    if (expected && expected.get(name) !== hash(bytes)) throw new Error("Archive contents changed during packaging.");
    seen.add(name.toLowerCase());
  }
  if (!seen.has(".env.example") || !seen.has("package.json") || (expected && expected.size !== seen.size)) {
    throw new Error("Incomplete source archive.");
  }
  return seen.size;
}

function scanFile(file, relative, secrets) {
  // Include binary assets and detect matches crossing chunk boundaries.
  const overlap = Math.max(4096, ...secrets.map(value => Buffer.byteLength(value)));
  const chunk = Buffer.allocUnsafe(Math.min(2 ** 20, fs.statSync(file).size) + overlap);
  const fd = fs.openSync(file, "r");
  try {
    let carry = 0;
    for (;;) {
      const n = fs.readSync(fd, chunk, carry, chunk.length - carry);
      checkBytes(relative, chunk.subarray(0, carry + n), secrets);
      if (!n) break;
      const end = n + carry;
      carry = Math.min(overlap, end);
      chunk.copy(chunk, 0, end - carry, end);
    }
  } finally { fs.closeSync(fd); }
}

export function auditDesktop(resources, secrets) {
  if (!fs.existsSync(path.join(resources, "nexus-app", "server.js"))) throw new Error("Missing packaged Next.js server.");
  const archive = path.join(resources, "app.asar");
  let count = 0;
  function scanFolder(folder, prefix) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      const name = prefix + entry.name;
      if (entry.isSymbolicLink()) throw new Error("Unexpected symlink in packaged resources.");
      if (entry.isDirectory()) scanFolder(file, name + "/");
      else if (entry.isFile() && file !== archive) {
        scanFile(file, name, secrets);
        count++;
      }
    }
  }
  scanFolder(resources, "");
  asar.uncache(archive);
  for (const member of asar.listPackage(archive)) {
    const name = normalize(member).replace(/^\//, "");
    // ASAR splits nested lookup keys on the host OS separator.
    const lookup = name.replaceAll("/", path.sep);
    const stat = asar.statFile(archive, lookup, false);
    if (stat.files) continue;
    if (stat.link || stat.size > 64 * 1024 * 1024) throw new Error("Unexpected packaged shell entry.");
    checkBytes(name, asar.extractFile(archive, lookup, false), secrets);
    count++;
  }
  return count;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const secrets = knownSecrets(process.cwd());
  const [mode, file] = process.argv.slice(2);
  if (mode === "--desktop" && file) console.log("Audited desktop files", auditDesktop(file, secrets));
  else if (mode === "--source" && file) console.log("Audited archive entries", await auditSourceZip(file, secrets));
  else if (mode === "--tree") console.log("Audited source files", sourceManifest(process.cwd(), secrets).size);
  else throw new Error("Use --desktop <Resources>, --source <archive.zip> or --tree.");
}
