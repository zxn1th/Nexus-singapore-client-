#!/usr/bin/env node
/**
 * Launches the packaged (unpacked) desktop app twice in smoke-test mode against a fresh temporary
 * userData directory: the first launch exercises first-run (account creation), the second one
 * exercises relaunch (persisted secrets, database, runtime copy). Prints both result files and
 * copies screenshots to dist/<platform>/smoke/. Exit code 0 only when both runs pass.
 *
 *   node desktop/scripts/smoke.mjs [path-to-executable]
 */
import fs from "node:fs";
import profiles from "../lib/smoke-profile.js";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLATFORM_DIR = { win32: "windows", darwin: "macos", linux: "linux" }[process.platform];

function findExecutable() {
  const base = path.join(root, "dist", PLATFORM_DIR);
  const candidates = {
    win32: [path.join(base, "win-unpacked", "NEXUS AI OS.exe")],
    darwin: (process.arch === "arm64" ? ["mac-arm64"] : ["mac", "mac-x64"]).map((d) => path.join(base, d, "NEXUS AI OS.app", "Contents", "MacOS", "NEXUS AI OS")),
    linux: [path.join(base, "linux-unpacked", "nexus-ai-os")],
  }[process.platform];
  return candidates.find((p) => fs.existsSync(p));
}

function launch(exe, userData, env, label) {
  return new Promise((resolve) => {
    console.log(`\n[smoke] ${label}: ${exe}`);
    const started = Date.now();
    const args = ["--smoke-test", "--disable-gpu"];
    if (process.platform === "linux" && process.env.CI === "true") args.push("--no-sandbox");
    // Exercise only the synthetic, on-device workflow in this disposable profile.
    const system = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      !/^(NEXUS_|SESSION_SECRET$|JWT_SECRET$|ENCRYPTION_SECRET$|STRIPE_|FIREBASE_|GOOGLE_|WHATSAPP_|MICROSOFT_|OPENAI_|ANTHROPIC_|DATABASE_URL$|ELECTRON_RUN_AS_NODE$)/.test(name)));
    const child = spawn(exe, args, {
      env: {
        ...system, ...env, NEXUS_DESKTOP_USER_DATA: userData, NEXUS_DESKTOP_SMOKE: "1", NEXUS_SMOKE_CASES: "1",
        NEXUS_IMMIGRATION: "on", NEXUS_CASE_REMOTE: "off", NEXUS_CASE_SCANNER: "fixture",
        NEXUS_CASE_STORAGE: "local", NEXUS_CASE_DELIVERY: "inbox",
        NEXUS_REEL_SCHEDULER: "off", NEXUS_REEL_AUTO_IMPORT: "off", NEXUS_BRAIN_FOLDER: "off",
        NEXUS_BRIEF_SCHEDULER: "off", NEXUS_TELEGRAM_CHAT: "off", NEXUS_PRODUCT_FINDER_SCHEDULER: "off",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const append = (chunk) => { output = (output + chunk).slice(-16000); };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", (error) => append(error.message));
    const timer = setTimeout(() => {
      console.error("[smoke] timeout, killing app");
      child.kill("SIGKILL");
    }, 8 * 60 * 1000);
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code, ms: Date.now() - started, output });
    });
  });
}

function readResult(userData) {
  const file = path.join(userData, "smoke-result.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function printResult(label, run, result) {
  console.log(`[smoke] ${label}: exit ${run.code} after ${(run.ms / 1000).toFixed(1)} s`);
  if (!result) {
    console.log(run.output.slice(-4000));
    console.log("[smoke] no smoke-result.json was written");
    return false;
  }
  for (const s of result.steps) {
    console.log(`  ${s.ok ? "PASS" : "FAIL"}  ${s.name}${s.detail ? `  (${typeof s.detail === "string" ? s.detail : JSON.stringify(s.detail)})` : ""}`);
  }
  return result.ok && run.code === 0;
}

const exe = process.argv[2] || findExecutable();
if (!exe || !fs.existsSync(exe)) {
  console.error(`[smoke] executable not found. Build first or pass a path. Looked for the ${PLATFORM_DIR} unpacked build.`);
  process.exit(2);
}

const userData = profiles.createSmokeProfile();
const credentials = { NEXUS_SMOKE_USERNAME: "smoke_admin", NEXUS_SMOKE_PASSWORD: crypto.randomBytes(16).toString("base64url") };
console.log(`[smoke] userData: ${userData}`);

const first = await launch(exe, userData, credentials, "launch 1 (first run)");
const firstResult = readResult(userData);
const firstOk = printResult("launch 1", first, firstResult);
if (firstResult) fs.renameSync(path.join(userData, "smoke-result.json"), path.join(userData, "smoke-result-1.json"));

const second = await launch(exe, userData, credentials, "launch 2 (relaunch)");
const secondResult = readResult(userData);
const secondOk = printResult("launch 2", second, secondResult);

const outDir = process.env.NEXUS_SMOKE_OUTPUT_DIR
  ? path.resolve(process.env.NEXUS_SMOKE_OUTPUT_DIR)
  : path.join(root, "dist", PLATFORM_DIR, "smoke");
fs.mkdirSync(outDir, { recursive: true });
for (const name of ["smoke-result-1.json", "smoke-result.json"]) {
  if (fs.existsSync(path.join(userData, name))) fs.copyFileSync(path.join(userData, name), path.join(outDir, name === "smoke-result.json" ? "smoke-result-2.json" : name));
}
const shots = path.join(userData, "smoke");
if (fs.existsSync(shots)) for (const f of fs.readdirSync(shots)) fs.copyFileSync(path.join(shots, f), path.join(outDir, f));
for (const name of ["main.log", "server.log"]) {
  const src = path.join(userData, "logs", name);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(outDir, name));
}
console.log(`\n[smoke] results and screenshots copied to ${outDir}`);

const persisted = firstResult?.accountCreatedThisRun === true &&
  secondResult?.accountCreatedThisRun === false &&
  !!firstResult.build?.sourceId && !!firstResult.build?.nextVersion &&
  firstResult.build.buildId?.startsWith(firstResult.build.sourceId + "-") &&
  firstResult.build.commit === secondResult.build?.commit &&
  firstResult.build.buildId === secondResult.build?.buildId;
if (!persisted) console.error("[smoke] The same owner and application build must survive relaunch.");
if (!(firstOk && secondOk && persisted)) {
  const serverLog = path.join(userData, "logs", "server.log");
  if (fs.existsSync(serverLog)) console.log(`\n[smoke] server.log tail:\n${fs.readFileSync(serverLog, "utf8").slice(-6000)}`);
  console.log(`\n[smoke] main.log tail:\n${fs.existsSync(path.join(userData, "logs", "main.log")) ? fs.readFileSync(path.join(userData, "logs", "main.log"), "utf8").slice(-4000) : "(none)"}`);
  process.exit(1);
}
fs.rmSync(userData, { recursive: true, force: true });
console.log("[smoke] PASS: first run and relaunch both succeeded");
