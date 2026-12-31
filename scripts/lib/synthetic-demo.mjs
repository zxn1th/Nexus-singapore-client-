import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createServer } from "node:net";
import {
  seedSynthetic,
  syntheticEnvironment,
} from "../../desktop/demo/fixtures.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../lib/auth/password.ts";
import { migrateDatabase, projectRoot } from "./migrate-db.mjs";

const loopback = "127.0.0.1";

export async function prepareDemo(dir, reset = false) {
  const env = syntheticEnvironment(dir, reset);
  migrateDatabase(env.DATABASE_URL);
  const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  try {
    await seedSynthetic(db, hashPassword(env.NEXUS_CASE_DEMO_PASSWORD));
  } finally {
    await db.$disconnect();
  }
  return env;
}
async function freePort(port) {
  const server = createServer();
  server.listen(port, loopback);
  await once(server, "listening");
  const actual = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return actual;
}
export async function startDemo({
  persistent = false,
  reset = false,
  publicEntry = false,
  mcpFixtureEndpoint,
  syntheticGemini = false,
  observeGemini,
  isolateFiles = false,
} = {}) {
  if (persistent && publicEntry) throw Error("Use a disposable test server.");
  const dir = persistent
    ? path.join(os.homedir(), ".nexus-workforce-synthetic-v1")
    : fs.mkdtempSync(path.join(os.tmpdir(), "nexus-test-"));
  const port = await freePort(
    persistent ? Number(process.env.NEXUS_DEMO_PORT || 3000) : 0,
  );
  const origin = "http://" + loopback + ":" + port;
  const demo = await prepareDemo(dir, reset);
  const built = process.env.NEXUS_DEMO_STANDALONE === "1";
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(PATH|HOME|USER|SystemRoot|SYSTEMROOT|TMPDIR|TEMP|TMP|LANG|ComSpec|LOCALAPPDATA|APPDATA)$/.test(
        name,
      ),
    ),
  );
  Object.assign(env, demo, {
    HOSTNAME: loopback,
    PORT: String(port),
    APP_ORIGIN: origin,
    NEXUS_CASE_ORIGIN: origin,
    NODE_ENV: built ? "production" : "development",
  });
  if (persistent && process.env.NEXUS_CASE_LOCAL_MODEL)
    env.NEXUS_CASE_LOCAL_MODEL = process.env.NEXUS_CASE_LOCAL_MODEL;
  if (mcpFixtureEndpoint) env.NEXUS_MCP_LOCAL_ENDPOINT = mcpFixtureEndpoint;
  if (publicEntry) {
    delete env.NEXUS_CASE_DEMO;
    delete env.NEXUS_CASE_DEMO_PASSWORD;
    Object.assign(env, {
      APP_URL: "https://nexusaios.space",
      NEXUS_IMMIGRATION: "off",
      NEXUS_REEL_SCHEDULER: "off",
      NEXUS_REEL_AUTO_IMPORT: "off",
      NEXUS_BRIEF_SCHEDULER: "off",
      NEXUS_PRODUCT_FINDER_SCHEDULER: "off",
      NEXUS_TELEGRAM_CHAT: "off",
      NEXUS_BRAIN_FOLDER: "off",
      NEXUS_ADMIN_UID: "local-demo-consultant",
      NEXUS_OWNER_IDS: "demo-consultant",
    });
    env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE = process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE || "core";
  }
  if (!built) env.NEXUS_DIST_DIR = persistent ? ".next-demo" : ".next-preview";
  const args = built
    ? [".next/standalone/server.js"]
    : [
        "node_modules/next/dist/bin/next",
        "dev",
        "--webpack",
        "--hostname",
        loopback,
        "--port",
        String(port),
      ];
  if (observeGemini && syntheticGemini) throw Error("The live test cannot use provider fixtures.");
  if (syntheticGemini || observeGemini || isolateFiles) {
    if (!built || persistent || ((syntheticGemini || observeGemini) && !publicEntry)) throw Error("Use a disposable standalone server.");
    // The standalone server changes its working directory to its own folder.
    // Second Brain stores notes there, so isolate the files as well as SQLite.
    const source = path.join(projectRoot, ".next", "standalone");
    const copy = path.join(dir, "worker-server");
    fs.cpSync(source, copy, {
      recursive: true,
      mode: fs.constants.COPYFILE_FICLONE,
      filter: file => !["data", ".env", ".env.local", "public/artifacts"].includes(path.relative(source, file).split(path.sep).join("/")),
    });
    args[0] = path.join(copy, "server.js");
    if (syntheticGemini) args.unshift("--require", path.join(projectRoot, "scripts/lib/worker-gemini.cjs"));
    if (observeGemini) args.unshift("--require", path.join(projectRoot, "scripts/lib/observe-gemini.cjs"));
  }
  let child;
  async function shutdown() {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 10000);
    try {
      await exited;
    } finally {
      clearTimeout(timeout);
    }
  }
  async function launch() {
    child = spawn(process.execPath, args, {
      cwd: projectRoot,
      env,
      stdio: observeGemini ? ["ignore", "ignore", "ignore", "ipc"] : "inherit",
    });
    if (observeGemini) child.on("message", observeGemini);
    for (let i = 0; i < 480; i++) {
      await delay(500);
      if (child.exitCode !== null || child.signalCode)
        throw Error("Demo server stopped during startup");
      const response = await fetch(origin + "/api/ready", {
        signal: AbortSignal.timeout(180000),
      }).catch(() => null);
      if (response?.ok) return;
    }
    throw Error("Demo server did not become ready");
  }
  async function stop() {
    await shutdown();
    if (!persistent) fs.rmSync(dir, { recursive: true, force: true });
  }
  try {
    await launch();
  } catch (err) {
    await stop();
    throw err;
  }
  return {
    origin,
    stop,
    async withDisposableDb(change) {
      if (persistent) throw Error("Test databases only.");
      const db = new PrismaClient({ datasourceUrl: demo.DATABASE_URL });
      try { return await change(db); }
      finally { await db.$disconnect(); }
    },
    async signInThroughForm(page, account, expectedFailure = false) {
      if (persistent || !publicEntry || !["consultant", "member"].includes(account) || new URL(page.url()).origin !== origin)
        throw Error("Use a local test login.");
      await page.locator("#account-identifier").fill("demo-" + account);
      await page.locator('input[name="password"]').fill(demo.NEXUS_CASE_DEMO_PASSWORD);
      const response = page.waitForResponse(res => res.url() === origin + "/api/auth/login");
      await page.locator('form button[type="submit"]').click();
      if (expectedFailure) return await response;
      if (!(await response).ok()) throw Error("Worker sign-in failed");
      await page.waitForURL(url => url.origin === origin && !url.pathname.startsWith("/login"));
    },
    async login(account) {
      if (persistent || !["consultant", "member", "other"].includes(account))
        throw Error("Test login only");
      const res = await fetch(origin + "/api/auth/login", {
        method: "POST",
        redirect: "error",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: "demo-" + account,
          password: demo.NEXUS_CASE_DEMO_PASSWORD,
        }),
      });
      const cookie = res.headers.get("set-cookie");
      if (!res.ok || !cookie?.includes("HttpOnly"))
        throw Error("No local test session");
      return cookie.split(";")[0];
    },
    async restart() {
      await shutdown();
      await launch();
    },
  };
}
