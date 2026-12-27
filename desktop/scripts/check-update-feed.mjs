// Checks the update feed files of a Windows build before they are uploaded to a release.
// Usage: node desktop/scripts/check-update-feed.mjs <dist/windows folder> <version> [expected provider]
// Exits 1 and says why when something does not match. Reads files only; uploads nothing.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const [dir, version, provider = "github"] = process.argv.slice(2);
if (!dir || !version) {
  console.error("usage: node desktop/scripts/check-update-feed.mjs <dist/windows folder> <version> [provider]");
  process.exit(2);
}

const problems = [];
const setup = `NEXUS-AI-OS-Setup-${version}-win-x64.exe`;
const setupPath = path.join(dir, setup);
const latestPath = path.join(dir, "latest.yml");
const blockmapPath = `${setupPath}.blockmap`;
const appUpdatePath = path.join(dir, "win-unpacked", "resources", "app-update.yml");

/** The few top-level and files[0] keys electron-builder writes; enough to compare without a YAML library. */
function readSimpleYaml(file) {
  const out = { files: [] };
  let current = null;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const item = raw.match(/^\s+-\s+(\w+):\s*(.*)$/);
    const nested = raw.match(/^\s{4}(\w+):\s*(.*)$/);
    const top = raw.match(/^(\w+):\s*(.*)$/);
    if (item) {
      current = { [item[1]]: item[2].replace(/^['"]|['"]$/g, "") };
      out.files.push(current);
    } else if (nested && current) {
      current[nested[1]] = nested[2].replace(/^['"]|['"]$/g, "");
    } else if (top) {
      current = null;
      if (top[1] !== "files") out[top[1]] = top[2].replace(/^['"]|['"]$/g, "");
    }
  }
  return out;
}

for (const file of [setupPath, blockmapPath, latestPath]) {
  if (!fs.existsSync(file)) problems.push(`missing ${path.basename(file)}`);
}

if (fs.existsSync(setupPath) && fs.existsSync(latestPath)) {
  const feed = readSimpleYaml(latestPath);
  const bytes = fs.readFileSync(setupPath);
  const sha512 = crypto.createHash("sha512").update(bytes).digest("base64");
  if (feed.version !== version) problems.push(`latest.yml version is ${feed.version}, expected ${version}`);
  if (feed.path !== setup) problems.push(`latest.yml path is ${feed.path}, expected ${setup}`);
  if (feed.sha512 !== sha512) problems.push("latest.yml sha512 does not match the installer");
  const entry = feed.files.find((f) => f.url === setup);
  if (!entry) problems.push(`latest.yml files list has no ${setup}`);
  else {
    if (entry.sha512 !== sha512) problems.push("latest.yml files[].sha512 does not match the installer");
    if (Number(entry.size) !== bytes.length) problems.push(`latest.yml size ${entry.size} is not the installer size ${bytes.length}`);
  }
  if (problems.length === 0) console.log(`latest.yml: version ${version}, ${setup}, ${bytes.length} bytes, sha512 matches`);
}

if (!fs.existsSync(appUpdatePath)) {
  problems.push("win-unpacked/resources/app-update.yml is missing (the installed app could not update)");
} else {
  const cfg = readSimpleYaml(appUpdatePath);
  if (cfg.provider !== provider) problems.push(`app-update.yml provider is ${cfg.provider}, expected ${provider}`);
  if (provider === "github" && (cfg.owner !== "karthikpandiyan10-ai" || cfg.repo !== "nexus-ai-os-releases")) {
    problems.push(`app-update.yml points at ${cfg.owner}/${cfg.repo}, expected karthikpandiyan10-ai/nexus-ai-os-releases`);
  }
  if (cfg.publisherName) problems.push("app-update.yml has a publisherName: unsigned installers would be refused");
  if (problems.length === 0) console.log(`app-update.yml: provider ${cfg.provider}${cfg.owner ? ` ${cfg.owner}/${cfg.repo}` : ""}, cache ${cfg.updaterCacheDirName}, no publisherName`);
}

if (problems.length) {
  for (const p of problems) console.error(`PROBLEM: ${p}`);
  process.exit(1);
}
console.log("update feed OK");
