"use strict";

/**
 * electron-builder afterPack hook: copies the prepared Next.js standalone bundle into the packed
 * app as resources/nexus-app. electron-builder's own extraResources copier always drops a root
 * node_modules folder (app-builder-lib/out/util/filter.js), which the standalone server needs,
 * so the copy is done here with Node's fs and the same forbidden-file filter used everywhere else.
 */
const fs = require("node:fs");
const path = require("node:path");
const { Arch } = require("builder-util");
const { MANIFEST_FILE, readManifest, findProblems, isRuntimeCache, writeManifest } = require("../lib/bundle-manifest");

const FORBIDDEN = [/^\.env(\..*)?$/, /^prisma\/[^/]*\.db(-[a-z]+)?$/, /ai-settings[^/]*\.json$/, /^data\//, /^public\/artifacts\//];
const REQUIRED = ["server.js", "lib/nexus/immigration/evidence/parse-worker.mjs", "node_modules/unpdf/dist/index.mjs", ".next/server", ".next/static", "prisma/migrations", "node_modules/@prisma/client", "node_modules/.prisma/client", "nexus-desktop-build.json", MANIFEST_FILE];

const PRISMA_ENGINE = /^node_modules\/\.prisma\/client\/(?:libquery_engine-.*\.node|query_engine-.*\.dll\.node)$/;
const PRISMA_CLIENT = "node_modules/.prisma/client";

function requiredPrismaEngine(platform, arch) {
  if (platform === "darwin" && arch === Arch.x64) return "libquery_engine-darwin.dylib.node";
  if (platform === "darwin" && arch === Arch.arm64) return "libquery_engine-darwin-arm64.dylib.node";
  if (platform === "win32" && arch === Arch.x64) return "query_engine-windows.dll.node";
  return null;
}

module.exports = async function afterPack(context) {
  const source = path.resolve(__dirname, "..", "..", ".next", "standalone");
  if (!fs.existsSync(path.join(source, "nexus-desktop-build.json"))) {
    throw new Error("after-pack: .next/standalone is not prepared. Run desktop/scripts/prepare-standalone.mjs first.");
  }
  const engine = requiredPrismaEngine(context.electronPlatformName, context.arch);
  const enginePath = engine ? `${PRISMA_CLIENT}/${engine}` : null;
  const sourceManifest = readManifest(source);
  if (sourceManifest.state !== "ok") throw new Error("after-pack: the source bundle manifest is unavailable.");
  if (enginePath && !sourceManifest.manifest.files.some(({ rel }) => rel === enginePath)) {
    throw new Error(`after-pack: missing the Prisma engine for this target: ${engine}.`);
  }
  const includeEngine = (rel) => !enginePath || !PRISMA_ENGINE.test(rel) || rel === enginePath;

  const resourcesDir =
    context.electronPlatformName === "darwin"
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : path.join(context.appOutDir, "resources");
  const target = path.join(resourcesDir, "nexus-app");
  fs.rmSync(target, { recursive: true, force: true });

  let files = 0;
  fs.cpSync(source, target, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    filter: (src) => {
      const rel = path.relative(source, src).split(path.sep).join("/");
      if (rel === "") return true;
      if (!includeEngine(rel) || isRuntimeCache(rel) || FORBIDDEN.some((re) => re.test(rel))) return false;
      files += 1;
      return true;
    },
  });
  for (const rel of REQUIRED) {
    if (!fs.existsSync(path.join(target, rel))) throw new Error(`after-pack: ${rel} is missing from ${target}`);
  }
  // Validate every copied source entry, then write the manifest for this specific package.
  const manifest = sourceManifest.manifest;
  const packedFiles = manifest.files.filter(({ rel }) => includeEngine(rel));
  const problems = findProblems(target, { ...manifest, files: packedFiles });
  if (problems.length > 0) throw new Error(`after-pack: ${problems.length} packed file(s) do not match ${MANIFEST_FILE} (first: ${problems[0].rel})`);

  const buildInfoName = "nexus-desktop-build.json";
  const buildInfoFile = path.join(target, buildInfoName);
  const buildInfo = JSON.parse(fs.readFileSync(buildInfoFile, "utf8"));
  buildInfo.bundleBytes = packedFiles.reduce((bytes, file) => bytes + (file.rel === buildInfoName ? 0 : file.size), 0);
  fs.writeFileSync(buildInfoFile, JSON.stringify(buildInfo, null, 2));
  writeManifest(target, { buildId: manifest.buildId });
  for (const rel of [".env", "prisma/nexus.db"]) {
    if (fs.existsSync(path.join(target, rel))) throw new Error(`after-pack: ${rel} must not be packaged`);
  }
  const { auditDesktop, knownSecrets } = await import("../../scripts/audit-distribution.mjs");
  const checked = auditDesktop(resourcesDir, knownSecrets(path.resolve(__dirname, "..", "..")));
  console.log(`  • inspected packaged shell and server  files=${checked}`);
  console.log(`  • copied standalone app  entries=${files} to=${path.relative(process.cwd(), target)}`);
};
