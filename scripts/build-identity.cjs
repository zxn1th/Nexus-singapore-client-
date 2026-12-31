const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

// Bind the packaged server to the sources used by Next, even for source archives
// and local builds that have not been committed. Exclude local settings and data.
function buildIdentity(root) {
  const inputs = [
    "app", "components", "hooks", "lib", "instrumentation.ts", "proxy.ts",
    "next.config.ts", "package.json", "package-lock.json", "postcss.config.mjs",
    "prisma/schema.prisma", "prisma/migrations", "scripts/build-identity.cjs",
  ];
  const digest = createHash("sha256");
  function add(relative) {
    const full = path.join(root, relative);
    if (fs.lstatSync(full).isDirectory()) {
      for (const file of fs.readdirSync(full).sort()) add(relative + "/" + file);
    } else if (/\.(?:[cm]?[jt]sx?|css|json|sql|prisma|svg)$/.test(relative)) {
      digest.update(relative + "\\0").update(fs.readFileSync(full)).update("\\0");
    }
  }
  inputs.forEach(add);
  const sourceId = digest.digest("hex").slice(0, 24);
  let commit = "archive";
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const head = git("rev-parse", "--short=12", "HEAD");
    const edits = git("status", "--porcelain", "--", ...inputs, "desktop");
    commit = head + (edits ? "-modified" : "");
  } catch { /* An exported source tree can still be identified by its digest. */ }
  return { commit, sourceId };
}

module.exports = { buildIdentity };
