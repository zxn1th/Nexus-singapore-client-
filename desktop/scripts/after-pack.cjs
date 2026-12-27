"use strict";

/**
 * electron-builder afterPack hook: copies the prepared Next.js standalone bundle into the packed
 * app as resources/nexus-app. electron-builder's own extraResources copier always drops a root
 * node_modules folder (app-builder-lib/out/util/filter.js), which the standalone server needs,
 * so the copy is done here with Node's fs and the same forbidden-file filter used everywhere else.
 */
const fs = require("node:fs");
const path = require("node:path");
const { MANIFEST_FILE, readManifest, findProblems } = require("../lib/bundle-manifest");

const FORBIDDEN = [/^\.env(\..*)?$/, /^prisma\/[^/]*\.db(-[a-z]+)?$/, /ai-settings[^/]*\.json$/, /^data\//, /^public\/artifacts\//];
const REQUIRED = ["server.js", "lib/nexus/immigration/evidence/parse-worker.mjs", "node_modules/unpdf/dist/index.mjs", ".next/server", ".next/static", "prisma/migrations", "node_modules/@prisma/client", "node_modules/.prisma/client", "nexus-desktop-build.json", MANIFEST_FILE];

module.exports = async function afterPack(context) {
  const source = path.resolve(__dirname, "..", "..", ".next", "standalone");
  if (!fs.existsSync(path.join(source, "nexus-desktop-build.json"))) {
    throw new Error("after-pack: .next/standalone is not prepared. Run desktop/scripts/prepare-standalone.mjs first.");
  }
  const resourcesDir =
    context.electronPlatformName === "darwin"
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : path.join(context.appOutDir, "resources");
  const target = path.join(resourcesDir, "nexus-app");
  fs.rmSync(target, { recursive: true, force: true });

  let files = 0;
  fs.cpSync(source, target, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(source, src).split(path.sep).join("/");
      if (rel === "") return true;
      if (FORBIDDEN.some((re) => re.test(rel))) return false;
      files += 1;
      return true;
    },
  });
  for (const rel of REQUIRED) {
    if (!fs.existsSync(path.join(target, rel))) throw new Error(`after-pack: ${rel} is missing from ${target}`);
  }
  // The desktop app refuses to start from a bundle that does not match its file list, so a mismatch
  // must stop the build here. If files inside nexus-app are ever changed after this point (for
  // example by code signing), the list has to be written again after that step.
  const list = readManifest(target);
  if (list.state !== "ok") throw new Error(`after-pack: ${MANIFEST_FILE} is missing or unreadable in ${target}`);
  const problems = findProblems(target, list.manifest);
  if (problems.length > 0) throw new Error(`after-pack: ${problems.length} packed file(s) do not match ${MANIFEST_FILE} (first: ${problems[0].rel})`);
  for (const rel of [".env", "prisma/nexus.db"]) {
    if (fs.existsSync(path.join(target, rel))) throw new Error(`after-pack: ${rel} must not be packaged`);
  }
  const { auditDesktop, knownSecrets } = await import("../../scripts/audit-distribution.mjs");
  const checked = auditDesktop(resourcesDir, knownSecrets(path.resolve(__dirname, "..", "..")));
  console.log(`  • inspected packaged shell and server  files=${checked}`);
  console.log(`  • copied standalone app  entries=${files} to=${path.relative(process.cwd(), target)}`);
};
