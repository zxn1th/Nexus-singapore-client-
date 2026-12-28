"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * The list of every file the application bundle ships (relative path and size), written as the
 * last step of desktop/scripts/prepare-standalone.mjs. The desktop app uses it to tell a complete
 * bundle from one the installer is still writing, and to complete a runtime copy that was cut short.
 */
const MANIFEST_FILE = "nexus-bundle-manifest.json";
const MANIFEST_VERSION = 1;

/** Same list as desktop/scripts/after-pack.cjs: these never reach the installed app. */
const NOT_SHIPPED = [/^\.env(\..*)?$/, /^prisma\/[^/]*\.db(-[a-z]+)?$/, /ai-settings[^/]*\.json$/, /^data\//, /^public\/artifacts\//];

function isRuntimeCache(rel) {
  return rel === ".next/cache" || rel.startsWith(".next/cache/");
}

/** Left out of the list: the list itself, files that never ship, and the cache the server rewrites. */
function isListed(rel) {
  if (rel === MANIFEST_FILE) return false;
  if (isRuntimeCache(rel)) return false;
  return !NOT_SHIPPED.some((re) => re.test(rel));
}

function* walkFiles(dir, prefix = "") {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) yield* walkFiles(path.join(dir, entry.name), rel);
    else if (entry.isFile()) yield rel;
  }
}

/** Builds the list for a bundle folder. Paths always use forward slashes. */
function buildManifest(bundleDir, { buildId = null } = {}) {
  const files = [];
  let totalBytes = 0;
  for (const rel of walkFiles(bundleDir)) {
    if (!isListed(rel)) continue;
    const size = fs.statSync(path.join(bundleDir, rel)).size;
    files.push([rel, size]);
    totalBytes += size;
  }
  files.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { version: MANIFEST_VERSION, buildId, fileCount: files.length, totalBytes, files };
}

function writeManifest(bundleDir, options) {
  const manifest = buildManifest(bundleDir, options);
  fs.writeFileSync(path.join(bundleDir, MANIFEST_FILE), JSON.stringify(manifest));
  return manifest;
}

function isSafeRelativePath(rel) {
  if (typeof rel !== "string" || rel === "" || rel.includes("\\") || rel.includes("\0")) return false;
  if (rel.startsWith("/") || /^[A-Za-z]:/.test(rel)) return false;
  return !rel.split("/").some((part) => part === "" || part === "." || part === "..");
}

/**
 * Reads the list from a bundle folder.
 *   { state: "none" }             no list (a bundle from before 0.1.27, or a development tree)
 *   { state: "broken" }           the list is there but cannot be used (still being written)
 *   { state: "ok", manifest }     a usable list
 */
function readManifest(bundleDir) {
  const file = path.join(bundleDir, MANIFEST_FILE);
  if (!fs.existsSync(file)) return { state: "none" };
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!raw || raw.version !== MANIFEST_VERSION || !Array.isArray(raw.files) || raw.files.length === 0) return { state: "broken" };
    if (raw.fileCount !== raw.files.length) return { state: "broken" };
    const files = [];
    let totalBytes = 0;
    for (const item of raw.files) {
      if (!Array.isArray(item) || !isSafeRelativePath(item[0]) || !Number.isInteger(item[1]) || item[1] < 0) return { state: "broken" };
      totalBytes += item[1];
      if (isListed(item[0])) files.push({ rel: item[0], size: item[1] });
    }
    if (raw.totalBytes !== totalBytes) return { state: "broken" };
    return { state: "ok", manifest: { buildId: typeof raw.buildId === "string" ? raw.buildId : null, fileCount: raw.fileCount, totalBytes, files } };
  } catch {
    return { state: "broken" };
  }
}

/** The listed files that are missing from a folder, or there with the wrong size. */
function findProblems(dir, manifest) {
  const problems = [];
  for (const file of manifest.files) {
    const stat = fs.statSync(path.join(dir, file.rel), { throwIfNoEntry: false });
    if (!stat || !stat.isFile() || stat.size !== file.size) problems.push(file);
  }
  return problems;
}

module.exports = { MANIFEST_FILE, buildManifest, writeManifest, readManifest, findProblems, isListed, isRuntimeCache };
