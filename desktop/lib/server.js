"use strict";

const fs = require("node:fs");
const net = require("node:net");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { toPrismaFileUrl } = require("./paths");

const HEALTH_POLL_MS = 500;

function isPortFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen({ port, host: "127.0.0.1" }, () => probe.close(() => resolve(true)));
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen({ port: 0, host: "127.0.0.1" }, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function choosePort(preferredPort) {
  if (preferredPort > 0 && (await isPortFree(preferredPort))) return preferredPort;
  return getFreePort();
}

/** Minimal HTTP client (no dependencies) used for health polling and smoke checks. */
function request(url, { method = "GET", headers = {}, body, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout after ${timeoutMs} ms`)));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForHealth(port, timeoutMs, isAlive) {
  const deadline = Date.now() + timeoutMs;
  let last = "no response yet";
  while (Date.now() < deadline) {
    if (!isAlive()) throw new Error(`server process exited before it became healthy (${last})`);
    try {
      const res = await request(`http://127.0.0.1:${port}/api/ready`, { timeoutMs: 5000 });
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
    } catch (error) {
      last = error.message;
    }
    await sleep(HEALTH_POLL_MS);
  }
  throw new Error(`server did not answer /api/ready within ${timeoutMs} ms (${last})`);
}

/**
 * Starts the Next.js standalone server as a child process using this executable in Node mode.
 * Secrets travel only through the child's environment; nothing is written to argv or disk.
 */
async function startServer({ runtimeDir, dbPath, secrets, preferredPort, startTimeoutMs, logFile, log }) {
  const { desktopServerEnv } = (await import("./hosted-cases.js")).default;
  const port = await choosePort(preferredPort);
  const origin = `http://localhost:${port}`;
  const env = {
    ...desktopServerEnv(process.env),
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    // OAuth redirect URIs must come back to this PC; Google only accepts the registered localhost address.
    NEXUS_APP_ORIGIN: origin,
    APP_ORIGIN: origin,
    NEXUS_DESKTOP: "1", // features that touch this PC's files (the NEXUS Brain folder) only run in the desktop app
    DATABASE_URL: toPrismaFileUrl(dbPath),
    NEXUS_CASE_ROOT: path.join(path.dirname(dbPath), "case-files"),
    NEXUS_CASE_ORIGIN: origin,
    ...secrets,
    EXECUTION_LAB_ENABLED: "false",
    AUTH_REQUIRE_VERIFIED_EMAIL: "false",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  delete env.NEXUS_DESKTOP_SMOKE;
  delete env.NEXUS_SMOKE_PASSWORD;
  delete env.NEXUS_SMOKE_USERNAME;
  delete env.NEXUS_SMOKE_CASES;

  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const out = fs.createWriteStream(logFile, { flags: "a" });
  out.write(`\n${new Date().toISOString()} [desktop] starting server on 127.0.0.1:${port} from ${runtimeDir}\n`);

  const child = spawn(process.execPath, [path.join(runtimeDir, "server.js")], {
    cwd: runtimeDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });

  let exited = false;
  child.on("exit", (code, signal) => {
    exited = true;
    log.info(`server: exited code=${code} signal=${signal}`);
    out.write(`${new Date().toISOString()} [desktop] server exited code=${code} signal=${signal}\n`);
  });
  child.on("error", (error) => log.error("server: spawn error", error));

  const started = Date.now();
  try {
    await waitForHealth(port, startTimeoutMs, () => !exited);
  } catch (error) {
    if (!exited) child.kill();
    throw new Error(`${error.message}. Server log: ${logFile}`);
  }
  log.info(`server: healthy on port ${port} after ${Date.now() - started} ms`);

  return {
    port,
    url: origin,
    child,
    startupMs: Date.now() - started,
    isRunning: () => !exited,
    stop() {
      if (!exited) child.kill();
    },
  };
}

module.exports = { startServer, request, choosePort };
