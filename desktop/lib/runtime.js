"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { readManifest, findProblems, isRuntimeCache } = require("./bundle-manifest");

const READY_MARKER = ".nexus-ready";
const BUILD_INFO_FILE = "nexus-desktop-build.json";
/** How long a launch waits for the installer to finish writing the bundle, and how often it looks. */
const SOURCE_WAIT_MS = 2 * 60 * 1000;
const SOURCE_RETRY_MS = 3000;
const UPDATE_STATUS = "Finishing the update…";
const UPDATE_IN_PROGRESS_MESSAGE = "NEXUS is still finishing an update. Please wait a minute, then open NEXUS again.";
const INCOMPLETE_COPY_MESSAGE = "NEXUS could not finish preparing its files. Please close NEXUS, wait a minute, then open it again.";

/** Files that must never leave the build machine, excluded again when copying the runtime. */
function isForbidden(relativePath) {
  const rel = relativePath.split(path.sep).join("/");
  if (/^\.env(\..*)?$/.test(rel)) return true;
  if (/^prisma\/[^/]*\.db(-[a-z]+)?$/.test(rel)) return true;
  if (/ai-settings[^/]*\.json$/.test(rel)) return true;
  return false;
}

/** User content and secrets: never copied from the bundle, never overwritten by a repair. */
function isUserContent(relativePath) {
  const rel = relativePath.split(path.sep).join("/");
  if (rel === "data" || rel.startsWith("data/")) return true;
  if (rel === "public/artifacts" || rel.startsWith("public/artifacts/")) return true;
  return isForbidden(rel);
}

/** Directories the application writes into relative to its working directory. */
const WRITABLE_DIRS = ["data/second-brain", "data/artifacts", "prisma", ".next/cache"];
/** User content carried from one runtime copy to the next on upgrade. */
const CARRY_OVER = ["data", "public/artifacts", "prisma/nexus-ai-settings.json"];
const LEGACY_DB_NAME = /^(.*\.db)(?:-[a-z]+)?$/;

/** Files the server cannot start without; checked on every launch. */
const ESSENTIAL_FILES = ["server.js", "package.json", ".next/BUILD_ID", "prisma/schema.prisma"];
/** Files a bundle from before 0.1.27 (no file list) must have before it is copied. */
const LEGACY_REQUIRED = [...ESSENTIAL_FILES, "node_modules/next/package.json"];

/**
 * For bundles from before 0.1.27, which have no file list. A runtime copy has been seen with an
 * empty prisma folder (the copy was cut short or blocked), which stops NEXUS at "Database migration
 * failed". Every launch re-copies anything essential that is missing, including each migration,
 * from the installed bundle. Bundles with a file list are completed by completeFromManifest instead.
 */
function repairRuntime(sourceAppDir, target, log) {
  const repaired = [];
  for (const rel of ESSENTIAL_FILES) {
    const from = path.join(sourceAppDir, rel);
    const to = path.join(target, rel);
    if (!fs.existsSync(to) && fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      repaired.push(rel);
    }
  }
  const sourceMigrations = path.join(sourceAppDir, "prisma", "migrations");
  if (fs.existsSync(sourceMigrations)) {
    for (const entry of fs.readdirSync(sourceMigrations, { withFileTypes: true })) {
      const rel = path.join("prisma", "migrations", entry.name);
      const check = entry.isDirectory() ? path.join(target, rel, "migration.sql") : path.join(target, rel);
      if (!fs.existsSync(check)) {
        fs.cpSync(path.join(sourceAppDir, rel), path.join(target, rel), { recursive: true });
        repaired.push(rel.split(path.sep).join("/"));
      }
    }
  }
  if (repaired.length > 0) log.warn(`runtime: restored missing files from the installed app: ${repaired.join(", ")}`);
  return repaired;
}

function ensureWritableDirs(dir) {
  for (const rel of WRITABLE_DIRS) fs.mkdirSync(path.join(dir, rel), { recursive: true });
  moveLegacyArtifacts(dir);
}

/**
 * Files NEXUS made used to sit in public/artifacts, which the server gives to anyone without a
 * sign-in. Before the server starts they are moved to data/artifacts, which only a signed-in
 * person can download from. Best effort: a failure here must never stop NEXUS starting.
 */
function moveLegacyArtifacts(dir) {
  try {
    const legacy = path.join(dir, "public", "artifacts");
    if (!fs.existsSync(legacy)) return;
    const target = path.join(dir, "data", "artifacts");
    fs.mkdirSync(target, { recursive: true });
    for (const entry of fs.readdirSync(legacy, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const from = path.join(legacy, entry.name);
      const name = entry.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
      try {
        fs.copyFileSync(from, path.join(target, name), fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const alternate = `old-${randomUUID()}-${name.slice(0, 140)}`;
        fs.copyFileSync(from, path.join(target, alternate), fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
      }
      fs.unlinkSync(from);
    }
    if (fs.readdirSync(legacy).length === 0) fs.rmSync(legacy, { recursive: true, force: true });
  } catch {
    // ignored on purpose
  }
}

/**
 * Merge older directory trees into the current runtime, leaving collisions in the older copy.
 */
function moveEntry(from, to) {
  const source = fs.lstatSync(from, { throwIfNoEntry: false });
  if (!source) return;
  const destination = fs.lstatSync(to, { throwIfNoEntry: false });
  if (!destination) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    return;
  }
  if (!source.isDirectory() || !destination.isDirectory()) return;
  for (const name of fs.readdirSync(from)) moveEntry(path.join(from, name), path.join(to, name));
  if (fs.readdirSync(from).length === 0) fs.rmdirSync(from);
}

/** Other runtime copies in the folder, the most recently used first. */
function otherRuntimes(runtimeRoot, buildId) {
  return fs
    .readdirSync(runtimeRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== buildId)
    .map((entry) => {
      const dir = path.join(runtimeRoot, entry.name);
      const marker = fs.statSync(path.join(dir, READY_MARKER), { throwIfNoEntry: false });
      return { name: entry.name, dir, mtime: (marker || fs.statSync(dir)).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

function contentPaths(dir) {
  const localEnvFiles = fs.readdirSync(dir).filter((name) => /^\.env(\..*)?$/.test(name));
  return [...CARRY_OVER, ...localEnvFiles].filter((rel) => {
    const parent = path.dirname(rel);
    return parent === "." || fs.lstatSync(path.join(dir, parent), { throwIfNoEntry: false })?.isDirectory();
  });
}

function legacyDatabaseGroups(dir) {
  const prisma = path.join(dir, "prisma");
  const groups = new Map();
  if (!fs.lstatSync(prisma, { throwIfNoEntry: false })?.isDirectory()) return groups;
  for (const name of fs.readdirSync(prisma)) {
    const match = name.match(LEGACY_DB_NAME);
    if (!match) continue;
    const rel = path.join("prisma", name);
    const files = groups.get(match[1]) || [];
    files.push(rel);
    groups.set(match[1], files);
  }
  return groups;
}

/** Carries data forward, saves conflicting versions, then removes the old application files. */
function retireOtherRuntimes(runtimeRoot, buildId, target, log) {
  for (const other of otherRuntimes(runtimeRoot, buildId)) {
    try {
      const legacy = legacyDatabaseGroups(other.dir);
      const paths = contentPaths(other.dir);
      const dataPaths = [...paths, ...[...legacy.values()].flat()];
      const isRuntime = fs.existsSync(path.join(other.dir, READY_MARKER))
        || fs.existsSync(path.join(other.dir, ".next", "BUILD_ID"))
        || dataPaths.some((rel) => fs.existsSync(path.join(other.dir, rel)));
      if (!isRuntime) continue;
      for (const rel of paths) moveEntry(path.join(other.dir, rel), path.join(target, rel));
      for (const [name, files] of legacy) {
        const targetDb = path.join(target, "prisma", name);
        // Keep a prior SQLite database and its journal files together on a conflict.
        if (fs.existsSync(targetDb) || files.some((rel) => fs.existsSync(path.join(target, rel)))) continue;
        for (const rel of files) moveEntry(path.join(other.dir, rel), path.join(target, rel));
      }
      const remaining = dataPaths.filter((rel) =>
        fs.lstatSync(path.join(other.dir, rel), { throwIfNoEntry: false }),
      );
      if (remaining.length) {
        const recoveryRoot = path.join(path.dirname(runtimeRoot), "runtime-recovery");
        fs.mkdirSync(recoveryRoot, { recursive: true, mode: 0o700 });
        const recovery = fs.mkdtempSync(path.join(recoveryRoot, `${other.name}-`));
        for (const rel of remaining) moveEntry(path.join(other.dir, rel), path.join(recovery, rel));
        log.info(`runtime: saved conflicting files from ${other.name} in recovery`);
      }
      fs.rmSync(other.dir, { recursive: true, force: true });
    } catch (error) {
      log.warn(`runtime: kept the old copy ${other.name} (${error.message})`);
    }
  }
}

function readBuildInfo(sourceAppDir) {
  const infoPath = path.join(sourceAppDir, BUILD_INFO_FILE);
  if (fs.existsSync(infoPath)) return JSON.parse(fs.readFileSync(infoPath, "utf8"));
  const buildIdPath = path.join(sourceAppDir, ".next", "BUILD_ID");
  if (!fs.existsSync(buildIdPath)) {
    throw new Error(`Application bundle not found at ${sourceAppDir}. Run "npm run build" and "npm run desktop:prepare" first.`);
  }
  return { buildId: fs.readFileSync(buildIdPath, "utf8").trim(), appVersion: "dev" };
}

function readJsonFile(file) {
  if (!fs.existsSync(file)) return { state: "none" };
  try {
    return { state: "ok", value: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch {
    return { state: "broken" };
  }
}

/**
 * Is the installed bundle all there? While the installer is still writing resources/nexus-app the
 * answer is no, and nothing may be copied from it.
 * Returns { complete, manifest (null for a bundle without a file list), reason }.
 */
function inspectSource(sourceAppDir, { packaged = false } = {}) {
  const list = readManifest(sourceAppDir);
  if (list.state === "broken") return { complete: false, manifest: null, reason: "the file list is still being written" };
  if (list.state === "ok") {
    const problems = findProblems(sourceAppDir, list.manifest);
    if (problems.length > 0) {
      return { complete: false, manifest: null, reason: `${problems.length} of ${list.manifest.files.length} files are not in place yet (first: ${problems[0].rel})` };
    }
    const buildIdFile = path.join(sourceAppDir, ".next", "BUILD_ID");
    const buildId = fs.existsSync(buildIdFile) ? fs.readFileSync(buildIdFile, "utf8").trim() : null;
    if (list.manifest.buildId && list.manifest.buildId !== buildId) {
      return { complete: false, manifest: null, reason: "the file list belongs to another build" };
    }
    return { complete: true, manifest: list.manifest, reason: null };
  }

  // No file list. A development tree always passes; an installed app must look like a finished older bundle.
  if (!packaged) return { complete: true, manifest: null, reason: null };
  const info = readJsonFile(path.join(sourceAppDir, BUILD_INFO_FILE));
  if (info.state !== "ok") return { complete: false, manifest: null, reason: "the build details are not in place yet" };
  if (info.value && info.value.manifest) return { complete: false, manifest: null, reason: "the file list is not in place yet" };
  const missing = LEGACY_REQUIRED.filter((rel) => !fs.existsSync(path.join(sourceAppDir, rel)));
  if (missing.length > 0) return { complete: false, manifest: null, reason: `not in place yet: ${missing.join(", ")}` };
  return { complete: true, manifest: null, reason: null };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits until the installed bundle is complete. NEXUS can be opened while the installer is still
 * writing it; copying then gave a half runtime copy that could not start ("Cannot find module
 * 'next'"). Waits about two minutes, then stops with a message a person can act on.
 */
async function waitForBundle({ sourceAppDir, packaged = false, log, onStatus, waitMs = SOURCE_WAIT_MS, retryMs = SOURCE_RETRY_MS }) {
  const deadline = Date.now() + waitMs;
  let waiting = false;
  for (;;) {
    const state = inspectSource(sourceAppDir, { packaged });
    if (state.complete) {
      if (waiting) log.info("runtime: the installed app is complete now");
      return state;
    }
    if (!waiting) {
      waiting = true;
      onStatus(UPDATE_STATUS);
      log.warn(`runtime: the installed app is not complete yet (${state.reason}). Waiting for the update to finish.`);
    }
    if (Date.now() >= deadline) {
      log.error(`runtime: the installed app is still not complete (${state.reason})`);
      const error = new Error(UPDATE_IN_PROGRESS_MESSAGE);
      error.code = "NEXUS_UPDATE_IN_PROGRESS";
      throw error;
    }
    await sleep(Math.max(1, Math.min(retryMs, deadline - Date.now())));
  }
}

/**
 * Makes the runtime copy match the file list: every listed file that is missing or has the wrong
 * size is copied again from the installed bundle. User content is never listed, so it is never
 * touched. Throws when the copy still does not match afterwards.
 */
async function completeFromManifest({ sourceAppDir, target, manifest, log, waitForSource }) {
  if (findProblems(target, manifest).length === 0) return [];
  // Never copy from an installed app that is itself incomplete.
  const source = await waitForSource();
  const list = source.manifest || manifest;
  const repaired = [];
  for (const file of findProblems(target, list)) {
    if (isUserContent(file.rel)) continue;
    const to = path.join(target, file.rel);
    await fs.promises.mkdir(path.dirname(to), { recursive: true });
    await fs.promises.copyFile(path.join(sourceAppDir, file.rel), to);
    repaired.push(file.rel);
  }
  const left = findProblems(target, list).filter((file) => !isUserContent(file.rel));
  if (left.length > 0) {
    log.error(`runtime: ${left.length} file(s) still do not match the installed app (first: ${left[0].rel})`);
    const error = new Error(INCOMPLETE_COPY_MESSAGE);
    error.code = "NEXUS_RUNTIME_INCOMPLETE";
    throw error;
  }
  if (repaired.length > 0) {
    const shown = repaired.slice(0, 20).join(", ");
    log.warn(`runtime: copied ${repaired.length} missing or damaged file(s) again from the installed app: ${shown}${repaired.length > 20 ? ", ..." : ""}`);
  }
  return repaired;
}

/**
 * The Next.js server writes next to its own files (data/, public/artifacts, .next/cache), and the
 * install location is read-only on every platform. The bundle is therefore copied once per build
 * into userData/runtime/<buildId>; later launches reuse it, and upgrades carry user content over.
 *
 * The copy is checked against the bundle's file list on every launch and completed when needed.
 * The ready marker is written only when the copy matches. Nothing here deletes user content.
 */
async function ensureRuntime({ sourceAppDir, runtimeRoot, buildId, log, onStatus, packaged = false, source = null, waitMs, retryMs }) {
  if (!packaged && process.env.NEXUS_DESKTOP_RUN_IN_PLACE === "1") {
    ensureWritableDirs(sourceAppDir);
    log.info(`runtime: running in place from ${sourceAppDir}`);
    return { dir: sourceAppDir, copied: false, ms: 0, repaired: [] };
  }

  if (typeof buildId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(buildId)) throw new Error("Invalid application build ID.");
  const target = path.join(runtimeRoot, buildId);
  const marker = path.join(target, READY_MARKER);
  const waitForSource = () => waitForBundle({ sourceAppDir, packaged, log, onStatus, waitMs, retryMs });

  if (fs.existsSync(marker)) {
    ensureWritableDirs(target);
    const list = readManifest(sourceAppDir);
    const manifest = list.state === "ok" ? list.manifest : list.state === "broken" ? (await waitForSource()).manifest : null;
    const repaired = manifest
      ? await completeFromManifest({ sourceAppDir, target, manifest, log, waitForSource })
      : repairRuntime(sourceAppDir, target, log);
    retireOtherRuntimes(runtimeRoot, buildId, target, log);
    ensureWritableDirs(target);
    return { dir: target, copied: false, ms: 0, repaired };
  }

  const checked = source && source.complete ? source : await waitForSource();
  onStatus("Preparing application files. This happens once per update.");
  const started = Date.now();
  fs.mkdirSync(runtimeRoot, { recursive: true });
  // A folder without the ready marker is a copy that was cut short. It is completed in place and
  // never deleted: it can already hold the user content carried over from the build before.
  if (fs.existsSync(target)) log.warn(`runtime: ${target} was not finished last time. Completing it.`);

  await fs.promises.cp(sourceAppDir, target, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    filter: (src) => {
      const rel = path.relative(sourceAppDir, src);
      return rel === "" || (!isUserContent(rel) && !isRuntimeCache(rel.split(path.sep).join("/")));
    },
  });

  ensureWritableDirs(target);
  const repaired = checked.manifest
    ? await completeFromManifest({ sourceAppDir, target, manifest: checked.manifest, log, waitForSource })
    : repairRuntime(sourceAppDir, target, log);

  const ms = Date.now() - started;
  fs.writeFileSync(marker, JSON.stringify({ buildId, preparedAt: new Date().toISOString(), ms }));
  retireOtherRuntimes(runtimeRoot, buildId, target, log);
  ensureWritableDirs(target);
  log.info(`runtime: prepared ${target} in ${ms} ms`);
  return { dir: target, copied: true, ms, repaired };
}

module.exports = {
  ensureRuntime,
  waitForBundle,
  inspectSource,
  readBuildInfo,
  isForbidden,
  isUserContent,
  repairRuntime,
  UPDATE_STATUS,
  UPDATE_IN_PROGRESS_MESSAGE,
};
