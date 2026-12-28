// Checks how the desktop app prepares and repairs its runtime copy (desktop/lib/runtime.js).
// Everything happens in a throwaway temp folder with a small SYNTHETIC bundle. The installed app,
// its data folder and the real database are never touched.
// Run: npm run test:runtime-repair
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const runtime = require("../desktop/lib/runtime.js");
const bundleManifest = require("../desktop/lib/bundle-manifest.js");
const { ensureRuntime, waitForBundle, inspectSource, UPDATE_STATUS, UPDATE_IN_PROGRESS_MESSAGE } = runtime;
const { MANIFEST_FILE, writeManifest, readManifest, findProblems } = bundleManifest;

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-runtime-repair-"));
const MARKER = ".nexus-ready";
let passed = 0;
let caseNo = 0;

async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

/** Files of the SYNTHETIC bundle: the same shape as the real one, a few bytes each. */
const BUNDLE_FILES = {
  "server.js": "// synthetic server\n",
  "package.json": '{"name":"synthetic-bundle"}\n',
  ".next/BUILD_ID": "BUILD_ID_PLACEHOLDER",
  ".next/server/app/page.js": "module.exports = 'page';\n",
  ".next/server/chunks/1.js": "module.exports = 1;\n",
  ".next/static/chunks/main.js": "console.log('main');\n",
  "node_modules/next/package.json": '{"name":"next"}\n',
  "node_modules/next/dist/server/next.js": "module.exports = {};\n",
  "node_modules/react/index.js": "module.exports = {};\n",
  "node_modules/@prisma/client/index.js": "module.exports = {};\n",
  "public/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>\n",
  "public/site.webmanifest": "{}\n",
  "prisma/schema.prisma": "// synthetic schema\n",
  "prisma/migrations/20260101000000_init/migration.sql": "CREATE TABLE a (id INTEGER);\n",
  "prisma/migrations/20260201000000_more/migration.sql": "CREATE TABLE b (id INTEGER);\n",
  "prisma/migrations/migration_lock.toml": 'provider = "sqlite"\n',
};
const BUNDLE_FILE_COUNT = Object.keys(BUNDLE_FILES).length + 1; // + nexus-desktop-build.json

function write(dir, rel, content) {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function read(dir, rel) {
  return fs.readFileSync(path.join(dir, rel), "utf8");
}

const exists = (dir, rel) => fs.existsSync(path.join(dir, rel));

/** A fresh folder with an installed bundle. `withManifest: false` gives a bundle from before 0.1.27. */
function makeCase(buildId, { withManifest = true } = {}) {
  caseNo += 1;
  const root = path.join(TMP, `case-${caseNo}`);
  const source = path.join(root, "resources", "nexus-app");
  const runtimeRoot = path.join(root, "userData", "runtime");
  for (const [rel, content] of Object.entries(BUNDLE_FILES)) write(source, rel, content.replace("BUILD_ID_PLACEHOLDER", buildId));
  write(source, "nexus-desktop-build.json", JSON.stringify({ buildId, appVersion: "0.0.0-synthetic", ...(withManifest ? { manifest: MANIFEST_FILE } : {}) }));
  const manifest = withManifest ? writeManifest(source, { buildId }) : null;
  return { root, source, runtimeRoot, buildId, target: path.join(runtimeRoot, buildId), manifest };
}

function recorder() {
  const lines = [];
  const statuses = [];
  const add = (level) => (text) => lines.push(`${level}: ${text}`);
  return { lines, statuses, log: { info: add("info"), warn: add("warn"), error: add("error") }, onStatus: (text) => statuses.push(text) };
}

/** Starts the runtime the way desktop/main.js does, as an installed app, with short waits. */
function launch(c, rec, extra = {}) {
  return ensureRuntime({ sourceAppDir: c.source, runtimeRoot: c.runtimeRoot, buildId: c.buildId, log: rec.log, onStatus: rec.onStatus, packaged: true, waitMs: 400, retryMs: 40, ...extra });
}

/** Leaves the bundle the way the installer had it on 20 Nov: part of node_modules, no public, no prisma, no root files. */
function makeHalfInstalled(source) {
  const held = path.join(path.dirname(source), "not-installed-yet");
  for (const rel of ["node_modules/next", "node_modules/react", "public", "prisma", "server.js", "package.json", "nexus-desktop-build.json", MANIFEST_FILE]) {
    if (!exists(source, rel)) continue;
    fs.mkdirSync(path.dirname(path.join(held, rel)), { recursive: true });
    fs.renameSync(path.join(source, rel), path.join(held, rel));
  }
  return () => fs.cpSync(held, source, { recursive: true });
}

function filesUnder(dir, prefix = "") {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? filesUnder(path.join(dir, entry.name), rel) : [rel];
  });
}

/** SYNTHETIC user content, as the running app would have written it. */
const USER_FILES = {
  "data/second-brain/notes/plan.md": "my plan (synthetic)\n",
  "data/artifacts/invoice-001.pdf": "%PDF synthetic invoice\n",
  "public/artifacts/old-report.pdf": "%PDF synthetic old report\n",
  "prisma/nexus-ai-settings.json": '{"synthetic":true}\n',
  "prisma/nexus.db": "synthetic database bytes\n",
};
/** Where each of those is expected afterwards (files in public/artifacts are moved to data/artifacts at launch). */
const USER_FILES_AFTER = Object.entries(USER_FILES).map(([rel, content]) => [rel.replace(/^public\/artifacts\//, "data/artifacts/"), content]);

function assertUserFilesSafe(dir, label) {
  for (const [rel, content] of USER_FILES_AFTER) {
    assert.ok(exists(dir, rel), `${label}: ${rel} is still there`);
    assert.equal(read(dir, rel), content, `${label}: ${rel} is unchanged`);
  }
}

console.log("runtime copy: self-repair checks (SYNTHETIC bundle in a temp folder)");

await check("the file list covers every file that ships, and not itself, user content or secrets", () => {
  const c = makeCase("list1");
  write(c.source, ".next/cache/fetch/x", "cache");
  write(c.source, "data/second-brain/keep.md", "user");
  write(c.source, "public/artifacts/a.pdf", "user");
  write(c.source, ".env", "SYNTHETIC=1");
  write(c.source, "prisma/nexus.db", "db");
  write(c.source, "prisma/nexus-ai-settings.json", "{}");
  const manifest = writeManifest(c.source, { buildId: "list1" });
  assert.equal(manifest.fileCount, BUNDLE_FILE_COUNT);
  assert.equal(manifest.files.length, BUNDLE_FILE_COUNT);
  assert.equal(manifest.totalBytes, manifest.files.reduce((sum, [, size]) => sum + size, 0));
  for (const [rel, size] of manifest.files) {
    assert.equal(fs.statSync(path.join(c.source, rel)).size, size, rel);
    assert.ok(!rel.includes("\\"), "paths use forward slashes");
  }
  const listed = manifest.files.map(([rel]) => rel);
  for (const rel of [MANIFEST_FILE, ".next/cache/fetch/x", "data/second-brain/keep.md", "public/artifacts/a.pdf", ".env", "prisma/nexus.db", "prisma/nexus-ai-settings.json"]) {
    assert.ok(!listed.includes(rel), `${rel} is not on the list`);
  }
  assert.ok(listed.includes("nexus-desktop-build.json") && listed.includes("prisma/migrations/20260201000000_more/migration.sql"));
  const back = readManifest(c.source);
  assert.equal(back.state, "ok");
  assert.equal(findProblems(c.source, back.manifest).length, 0);
  fs.writeFileSync(path.join(c.source, MANIFEST_FILE), '{"version":1,"files":[["server.js",1');
  assert.equal(readManifest(c.source).state, "broken", "a half-written list is not trusted");
  fs.writeFileSync(path.join(c.source, MANIFEST_FILE), JSON.stringify({ version: 1, buildId: "x", fileCount: 1, totalBytes: 1, files: [["../outside.txt", 1]] }));
  assert.equal(readManifest(c.source).state, "broken", "a list that points outside the bundle is not trusted");
});

await check("a complete bundle is copied, and the ready marker is written", async () => {
  const c = makeCase("fresh1");
  const rec = recorder();
  const result = await launch(c, rec);
  assert.equal(result.copied, true);
  assert.equal(result.dir, c.target);
  assert.equal(findProblems(c.target, readManifest(c.source).manifest).length, 0, "every listed file is in the runtime copy");
  assert.ok(exists(c.target, MARKER));
  assert.deepEqual(rec.statuses, ["Preparing application files. This happens once per update."]);
  const again = await launch(c, recorder());
  assert.equal(again.copied, false);
  assert.deepEqual(again.repaired, [], "a healthy copy is left alone on the next launch");
});

await check("a half-installed bundle is never copied: NEXUS waits, then asks the person to try again in a minute", async () => {
  const c = makeCase("half1");
  makeHalfInstalled(c.source);
  assert.equal(inspectSource(c.source, { packaged: true }).complete, false);
  const rec = recorder();
  const started = Date.now();
  await assert.rejects(launch(c, rec), (error) => error.code === "NEXUS_UPDATE_IN_PROGRESS" && error.message === UPDATE_IN_PROGRESS_MESSAGE);
  assert.ok(Date.now() - started >= 350, "it waited before giving up");
  assert.match(UPDATE_IN_PROGRESS_MESSAGE, /wait a minute, then open NEXUS again/);
  assert.deepEqual(rec.statuses, [UPDATE_STATUS], "one clear status line, nothing about preparing files");
  assert.equal(UPDATE_STATUS, "Finishing the update…");
  assert.deepEqual(filesUnder(c.runtimeRoot), [], "not one file was copied");
  assert.ok(!exists(c.target, MARKER));
});

await check("the same when only some files are missing or cut short", async () => {
  const c = makeCase("half2");
  fs.rmSync(path.join(c.source, "node_modules", "react"), { recursive: true });
  let state = inspectSource(c.source, { packaged: true });
  assert.equal(state.complete, false);
  assert.match(state.reason, /1 of 17 files are not in place yet \(first: node_modules\/react\/index\.js\)/);
  write(c.source, "node_modules/react/index.js", "modu"); // the installer is part-way through this file
  state = inspectSource(c.source, { packaged: true });
  assert.equal(state.complete, false, "a file with the wrong size counts as not there");
  await assert.rejects(launch(c, recorder()), /wait a minute/);
  assert.deepEqual(filesUnder(c.runtimeRoot), []);
});

await check("when the installer finishes during the wait, NEXUS carries on by itself", async () => {
  const c = makeCase("half3");
  const finishInstall = makeHalfInstalled(c.source);
  const rec = recorder();
  setTimeout(finishInstall, 120);
  const result = await launch(c, rec, { waitMs: 5000, retryMs: 40 });
  assert.equal(result.copied, true);
  assert.deepEqual(rec.statuses, [UPDATE_STATUS, "Preparing application files. This happens once per update."]);
  assert.equal(findProblems(c.target, readManifest(c.source).manifest).length, 0);
  assert.ok(exists(c.target, MARKER));
  assert.ok(rec.lines.some((line) => /installed app is complete now/.test(line)));
});

await check("startup check (before the build details are read) waits the same way", async () => {
  const c = makeCase("half4");
  makeHalfInstalled(c.source);
  const rec = recorder();
  await assert.rejects(waitForBundle({ sourceAppDir: c.source, packaged: true, log: rec.log, onStatus: rec.onStatus, waitMs: 150, retryMs: 30 }), /wait a minute/);
  // The build details arrived but the file list has not: still installing, not an old bundle.
  const d = makeCase("half5");
  fs.rmSync(path.join(d.source, MANIFEST_FILE));
  assert.equal(inspectSource(d.source, { packaged: true }).complete, false);
  assert.match(inspectSource(d.source, { packaged: true }).reason, /file list is not in place yet/);
});

await check("the 20 Nov case: a half copy that already has the ready marker is completed on the next launch", async () => {
  const c = makeCase("repair1");
  await launch(c, recorder());
  // What was left on the Owner's PC: part of node_modules, no public folder, an empty prisma folder.
  fs.rmSync(path.join(c.target, "node_modules", "next"), { recursive: true });
  fs.rmSync(path.join(c.target, "node_modules", "react"), { recursive: true });
  fs.rmSync(path.join(c.target, "public"), { recursive: true });
  fs.rmSync(path.join(c.target, "prisma"), { recursive: true });
  fs.mkdirSync(path.join(c.target, "prisma"));
  write(c.target, ".next/server/chunks/1.js", "modu"); // cut short: there, but the wrong size
  for (const [rel, content] of Object.entries(USER_FILES)) write(c.target, rel, content);
  const manifest = readManifest(c.source).manifest;
  const before = findProblems(c.target, manifest).map((file) => file.rel);
  assert.equal(before.length, 10, "10 of the 17 files are missing or cut short");
  assert.ok(exists(c.target, MARKER), "the old version wrote the marker anyway");

  const rec = recorder();
  const result = await launch(c, rec);
  assert.equal(result.copied, false);
  assert.deepEqual([...result.repaired].sort(), [...before].sort(), "exactly the missing and cut-short files were copied again");
  assert.equal(findProblems(c.target, manifest).length, 0);
  assert.equal(read(c.target, "node_modules/next/package.json"), BUNDLE_FILES["node_modules/next/package.json"]);
  assert.equal(read(c.target, ".next/server/chunks/1.js"), BUNDLE_FILES[".next/server/chunks/1.js"]);
  assert.equal(read(c.target, "prisma/migrations/20260101000000_init/migration.sql"), BUNDLE_FILES["prisma/migrations/20260101000000_init/migration.sql"]);
  assert.ok(rec.lines.some((line) => /^warn: runtime: copied 10 missing or damaged file\(s\) again from the installed app: /.test(line)), "the repair is written to the log");
  assertUserFilesSafe(c.target, "after the repair");
  assert.deepEqual((await launch(c, recorder())).repaired, [], "nothing left to repair on the launch after");
});

await check("a half copy with the marker is not repaired from a half-installed bundle", async () => {
  const c = makeCase("repair2");
  await launch(c, recorder());
  fs.rmSync(path.join(c.target, "public"), { recursive: true });
  write(c.target, "data/second-brain/note.md", "keep me (synthetic)\n");
  fs.rmSync(path.join(c.source, "node_modules", "react"), { recursive: true }); // the installer is busy again
  const rec = recorder();
  await assert.rejects(launch(c, rec), /wait a minute/);
  assert.deepEqual(rec.statuses, [UPDATE_STATUS]);
  assert.ok(!exists(c.target, "public/logo.svg"), "nothing was copied from the incomplete bundle");
  assert.equal(read(c.target, "data/second-brain/note.md"), "keep me (synthetic)\n");
});

await check("a copy that was cut short before the marker is completed in place, and the user content in it survives", async () => {
  const c = makeCase("inplace1");
  // An update that stopped half-way: a few files copied, user content already carried over, no marker.
  write(c.target, "server.js", "// syn"); // cut short
  write(c.target, ".next/BUILD_ID", "inplace1");
  for (const [rel, content] of Object.entries(USER_FILES)) write(c.target, rel, content);
  assert.ok(!exists(c.target, MARKER));
  const rec = recorder();
  const result = await launch(c, rec);
  assert.equal(result.copied, true);
  assert.equal(findProblems(c.target, readManifest(c.source).manifest).length, 0);
  assert.equal(read(c.target, "server.js"), BUNDLE_FILES["server.js"]);
  assert.ok(exists(c.target, MARKER));
  assertUserFilesSafe(c.target, "after completing the copy");
  assert.ok(rec.lines.some((line) => /was not finished last time/.test(line)));
});

await check("the ready marker appears only when the copy matches the file list", async () => {
  const c = makeCase("marker1");
  // The bundle looks complete to the first check, but one file cannot be copied properly: a folder
  // sits where the file should go in the runtime copy.
  fs.mkdirSync(path.join(c.target, "public", "logo.svg"), { recursive: true });
  write(c.target, "data/artifacts/keep.txt", "keep me (synthetic)\n");
  await assert.rejects(launch(c, recorder()));
  assert.ok(!exists(c.target, MARKER), "no marker while the copy is not complete");
  assert.equal(read(c.target, "data/artifacts/keep.txt"), "keep me (synthetic)\n", "and nothing of the user's was deleted");
  fs.rmSync(path.join(c.target, "public", "logo.svg"), { recursive: true });
  const result = await launch(c, recorder());
  assert.equal(result.copied, true);
  assert.ok(exists(c.target, MARKER), "the marker is written once everything matches");
  assert.equal(read(c.target, "data/artifacts/keep.txt"), "keep me (synthetic)\n");
});

await check("an update carries user content over from every older copy, then removes the old copies", async () => {
  const old = makeCase("old1");
  await launch(old, recorder());
  for (const [rel, content] of Object.entries(USER_FILES)) write(old.target, rel, content);
  // A copy from an update that never finished, holding one more file of the user's.
  const stuck = path.join(old.runtimeRoot, "stuck-build");
  write(stuck, "data/second-brain/only-here.md", "only in the unfinished copy (synthetic)\n");
  write(stuck, "data/second-brain/notes/plan.md", "an older plan (synthetic)\n");
  write(stuck, "prisma/nexus.db", "a different database");
  write(stuck, "prisma/nexus.db-wal", "its matching journal");
  write(old.target, ".env", "SYNTHETIC_CONNECTOR_KEY=fixture\n");
  const past = new Date(Date.now() - 3600_000);
  fs.utimesSync(stuck, past, past);

  // The new version is installed over the old one.
  const next = makeCase("new1");
  fs.rmSync(old.source, { recursive: true });
  fs.cpSync(next.source, old.source, { recursive: true });
  const c = { ...old, buildId: "new1", target: path.join(old.runtimeRoot, "new1") };
  const result = await launch(c, recorder());
  assert.equal(result.copied, true);
  assertUserFilesSafe(c.target, "after the update");
  assert.equal(read(c.target, "data/second-brain/only-here.md"), "only in the unfinished copy (synthetic)\n");
  assert.equal(read(c.target, "data/second-brain/notes/plan.md"), USER_FILES["data/second-brain/notes/plan.md"], "the newest copy of a file wins");
  assert.equal(read(c.target, ".env"), "SYNTHETIC_CONNECTOR_KEY=fixture\n");
  assert.ok(!exists(c.target, "prisma/nexus.db-wal"), "a different database's journal stays with that database");
  const recoveryRoot = path.join(path.dirname(c.runtimeRoot), "runtime-recovery");
  const [recovered] = fs.readdirSync(recoveryRoot);
  const recoveredDir = path.join(recoveryRoot, recovered);
  assert.equal(read(recoveredDir, "data/second-brain/notes/plan.md"), "an older plan (synthetic)\n");
  assert.equal(read(recoveredDir, "prisma/nexus.db"), "a different database");
  assert.equal(read(recoveredDir, "prisma/nexus.db-wal"), "its matching journal");
  assert.deepEqual(fs.readdirSync(c.runtimeRoot), ["new1"], "old copies are removed only after the new one is ready");
  assert.ok(exists(c.target, MARKER));
});

await check("a failed update leaves the old copy and its user content where they are", async () => {
  const old = makeCase("old2");
  await launch(old, recorder());
  for (const [rel, content] of Object.entries(USER_FILES)) write(old.target, rel, content);
  const next = makeCase("new2");
  fs.rmSync(old.source, { recursive: true });
  fs.cpSync(next.source, old.source, { recursive: true });
  makeHalfInstalled(old.source);
  // Only .next/BUILD_ID tells the new build apart at this point, as on 20 Nov.
  const c = { ...old, buildId: "new2", target: path.join(old.runtimeRoot, "new2") };
  await assert.rejects(launch(c, recorder()), /wait a minute/);
  assert.deepEqual(fs.readdirSync(c.runtimeRoot), ["old2"]);
  for (const [rel, content] of Object.entries(USER_FILES)) assert.equal(read(old.target, rel), content, `${rel} untouched in the old copy`);
});

await check("files that must never ship are not copied even if they are in the bundle folder", async () => {
  const c = makeCase("secrets1");
  write(c.source, ".env", "SYNTHETIC=1");
  write(c.source, "prisma/nexus.db", "db");
  write(c.source, "data/second-brain/from-bundle.md", "x");
  write(c.source, ".next/cache/fetch-cache/fixture", "stale cache");
  await launch(c, recorder());
  for (const rel of [".env", "prisma/nexus.db", "data/second-brain/from-bundle.md", ".next/cache/fetch-cache/fixture"]) {
    assert.ok(!exists(c.target, rel), `${rel} was not copied`);
  }
  assert.equal(read(c.source, ".next/cache/fetch-cache/fixture"), "stale cache", "the source cache stays in place");
});

await check("running in place preserves source data and leaves managed copies alone", async () => {
  const c = makeCase("in-place");
  await launch(c, recorder());
  write(c.target, "data/artifacts/managed.txt", "keep the managed copy");
  write(c.source, ".next/cache/fetch-cache/local", "keep the source cache");
  write(c.source, "data/artifacts/source.txt", "keep the source data");
  const previous = process.env.NEXUS_DESKTOP_RUN_IN_PLACE;
  process.env.NEXUS_DESKTOP_RUN_IN_PLACE = "1";
  try {
    const installed = await launch(c, recorder());
    assert.equal(installed.dir, c.target, "installed apps never run against read-only resources");
    const run = await launch(c, recorder(), { packaged: false });
    assert.equal(run.dir, c.source);
    assert.equal(read(c.source, ".next/cache/fetch-cache/local"), "keep the source cache");
    assert.equal(read(c.source, "data/artifacts/source.txt"), "keep the source data");
    assert.equal(read(c.target, "data/artifacts/managed.txt"), "keep the managed copy");
  } finally {
    if (previous === undefined) delete process.env.NEXUS_DESKTOP_RUN_IN_PLACE;
    else process.env.NEXUS_DESKTOP_RUN_IN_PLACE = previous;
  }
});

await check("a bundle from before 0.1.27 (no file list) still starts, and its old repair still works", async () => {
  const c = makeCase("legacy1", { withManifest: false });
  assert.equal(readManifest(c.source).state, "none");
  const state = inspectSource(c.source, { packaged: true });
  assert.ok(state.complete && state.manifest === null);
  const rec = recorder();
  const result = await launch(c, rec);
  assert.equal(result.copied, true);
  assert.ok(exists(c.target, MARKER));
  for (const rel of Object.keys(BUNDLE_FILES)) assert.ok(exists(c.target, rel), `${rel} copied`);
  fs.rmSync(path.join(c.target, "prisma", "migrations"), { recursive: true });
  fs.rmSync(path.join(c.target, "server.js"));
  const repaired = (await launch(c, recorder())).repaired;
  assert.deepEqual([...repaired].sort(), ["prisma/migrations/20260101000000_init", "prisma/migrations/20260201000000_more", "prisma/migrations/migration_lock.toml", "server.js"]);
});

await check("an old bundle's unfinished copy is no longer wiped: user content in it survives", async () => {
  const c = makeCase("legacy2", { withManifest: false });
  write(c.target, "server.js", "// syn");
  for (const [rel, content] of Object.entries(USER_FILES)) write(c.target, rel, content);
  await launch(c, recorder());
  assert.ok(exists(c.target, MARKER));
  assert.equal(read(c.target, "server.js"), BUNDLE_FILES["server.js"]);
  assertUserFilesSafe(c.target, "old bundle, unfinished copy");
});

await check("an installed old bundle that is itself half-installed is not copied either", async () => {
  const c = makeCase("legacy3", { withManifest: false });
  fs.rmSync(path.join(c.source, "node_modules", "next"), { recursive: true });
  await assert.rejects(launch(c, recorder()), /wait a minute/);
  assert.deepEqual(filesUnder(c.runtimeRoot), []);
  // A development tree (not installed) keeps today's behaviour and is not held up.
  assert.equal(inspectSource(c.source, { packaged: false }).complete, true);
});

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`runtime repair: ${passed} checks passed`);
