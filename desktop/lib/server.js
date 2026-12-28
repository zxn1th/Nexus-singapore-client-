"use strict";

const { realpathSync } = require("node:fs");
const net = require("node:net");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { toPrismaFileUrl } = require("./paths");
const { createRotatingLog } = require("./rotating-log");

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
      // A response can lose its socket after headers but before the last byte.
      res.once("error", reject);
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    // An idle timeout alone never fires while an incomplete response trickles in.
    const deadline = setTimeout(() => req.destroy(new Error(`timeout after ${timeoutMs} ms`)), timeoutMs);
    req.once("close", () => clearTimeout(deadline));
    req.once("error", reject);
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
      const res = await request(`http://127.0.0.1:${port}/api/ready`, {
        timeoutMs: Math.min(5000, Math.max(1, deadline - Date.now())),
      });
      last = `HTTP ${res.status}`;
      if (res.status === 200) {
        last = "invalid readiness response";
        try {
          if (JSON.parse(res.body)?.status === "ready" && isAlive()) return;
        } catch {
          // Retry while the embedded server is still starting.
        }
      }
    } catch (error) {
      last = error.message;
    }
    await sleep(Math.min(HEALTH_POLL_MS, Math.max(1, deadline - Date.now())));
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
    NEXUS_DESKTOP_PROFILE_DIR: realpathSync(path.dirname(dbPath)),
    EXECUTION_LAB_ENABLED: "false",
    AUTH_REQUIRE_VERIFIED_EMAIL: "false",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  delete env.NEXUS_DESKTOP_SMOKE;
  delete env.NEXUS_SMOKE_PASSWORD;
  delete env.NEXUS_SMOKE_USERNAME;
  delete env.NEXUS_SMOKE_CASES;

  const out = createRotatingLog(logFile);
  out.write(`\n${new Date().toISOString()} [desktop] starting server on 127.0.0.1:${port} from ${runtimeDir}\n`);

  const child = spawn(process.execPath, [path.join(runtimeDir, "server.js")], {
    cwd: runtimeDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  out.on("error", (error) => {
    log.warn(`server: could not write diagnostics (${error.message})`);
    child.stdout.resume();
    child.stderr.resume();
  });

  let exited = false;
  child.on("exit", (code, signal) => {
    exited = true;
    log.info(`server: exited code=${code} signal=${signal}`);
  });
  child.once("close", (code, signal) => {
    if (!out.destroyed) out.end(`${new Date().toISOString()} [desktop] server closed code=${code} signal=${signal}\n`);
  });
  child.once("error", (error) => {
    exited = true;
    log.error("server: spawn error", error);
  });

  let stopping;
  const terminate = () => {
    if (!exited && !child.killed) child.kill();
  };
  function stop() {
    if (stopping) return stopping;
    if (exited) return Promise.resolve();
    stopping = new Promise((resolve) => {
      const timer = setTimeout(() => {
        log.warn("server: shutdown timed out, terminating the local process");
        if (!exited) child.kill("SIGKILL");
        resolve();
      }, 12000);
      child.once("close", () => {
        clearTimeout(timer);
        resolve();
      });
      terminate();
    });
    return stopping;
  }

  // Until this promise resolves the shell does not yet have a server handle.
  process.once("exit", terminate);
  const started = Date.now();
  try {
    await waitForHealth(port, startTimeoutMs, () => !exited);
  } catch (error) {
    await stop();
    throw new Error(`${error.message}. Server log: ${logFile}`);
  } finally {
    process.removeListener("exit", terminate);
  }
  log.info(`server: healthy on port ${port} after ${Date.now() - started} ms`);

  return {
    port,
    url: origin,
    child,
    startupMs: Date.now() - started,
    isRunning: () => !exited,
    stop,
  };
}

module.exports = { startServer, request, choosePort };
