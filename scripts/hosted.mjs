// Run from the release root with the service's real environment injected.
// The preflight does not initialize accounts, migrate data or call any providers.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { hostedBlockers } from "../lib/production/config.mjs";
import { databaseReady } from "../lib/auth/readiness.ts";
import bundleManifest from "../desktop/lib/bundle-manifest.js";
import { buildIdentity } from "./build-identity.cjs";

const root = path.resolve(".next/standalone");
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const env = { ...process.env, NODE_ENV: "production" };
let builtClient;
let current = false;
try {
  builtClient = read(".next/required-server-files.json").config.env.NEXUS_BUILT_CLIENT_CONFIG;
  const prepared = read("nexus-desktop-build.json");
  const bundle = bundleManifest.readManifest(root);
  current = prepared.sourceId === buildIdentity(process.cwd()).sourceId &&
    prepared.buildId === fs.readFileSync(path.join(root, ".next/BUILD_ID"), "utf8").trim() &&
    fs.existsSync(path.join(root, "server.js")) && bundle.state === "ok" &&
    bundle.manifest.buildId === prepared.buildId && bundleManifest.findProblems(root, bundle.manifest).length === 0 &&
    !fs.readdirSync(root).some(name => /^\.env(?:\.|$)/.test(name));
} catch { /* A missing build is reported without echoing paths or file contents. */ }
const errors = hostedBlockers(env, builtClient);
if (!current) errors.push("Run the production build and prepare the standalone bundle from this source.");
if (!errors.length) {
  let database;
  try {
    const file = env.DATABASE_URL.slice(5);
    if (["-wal", "-journal"].some(ext => fs.existsSync(file + ext) && fs.statSync(file + ext).size)) {
      errors.push("Stop writers and checkpoint the SQLite database before preflight.");
    } else {
      database = new DatabaseSync(pathToFileURL(file).href + "?immutable=1", { readOnly: true });
      const ok = await databaseReady({ $queryRaw: ([sql]) => database.prepare(sql).all() });
      if (!ok || database.prepare("PRAGMA quick_check").get()?.quick_check !== "ok" ||
          database.prepare("PRAGMA foreign_key_check").get()) errors.push("Check migrations, SQLite integrity and foreign keys.");
    }
  } catch {
    errors.push("Unable to validate the private database.");
  } finally { database?.close(); }
}
if (errors.length) {
  for (const message of errors) console.error("BLOCKED", message);
  process.exitCode = 1;
} else if (process.argv.includes("--start")) {
  Object.assign(process.env, { NODE_ENV: "production", NEXUS_HOSTED: "1", NEXUS_APP_ORIGIN: env.APP_ORIGIN, HOSTNAME: "127.0.0.1" });
  await import(pathToFileURL(path.join(root, "server.js")).href);
} else {
  console.log("Hosted configuration, bundle and SQLite checks passed. External services have not been contacted.");
}
