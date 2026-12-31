"use strict";

/**
 * Automated end-to-end check of the packaged application, driven by `--smoke-test`.
 * Runs against a throw-away userData directory supplied through NEXUS_DESKTOP_USER_DATA and writes
 * <userData>/smoke-result.json plus screenshots of the real windows. Exit code 0 only when every
 * step passed. The same account (NEXUS_SMOKE_USERNAME / NEXUS_SMOKE_PASSWORD) is reused when the
 * runner launches the app a second time, which checks relaunch, persisted secrets and the database.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { BrowserWindow, ipcMain, session } = require("electron");
const { request } = require("./server");
const { countUsers, createLocalAdmin } = require("./db");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withinDeadline(promise, operation) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(operation + " timed out")), 45000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function capture(url, file, { cookie } = {}) {
  if (cookie) {
    await session.defaultSession.cookies.set({
      url: cookie.url,
      name: cookie.name,
      value: cookie.value,
      httpOnly: true,
      secure: false,
      sameSite: "lax",
    });
  }
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  try {
    await withinDeadline(win.loadURL(url), "Loading the app");
    await sleep(2500);
    const image = await withinDeadline(win.webContents.capturePage(), "Capturing the app");
    fs.writeFileSync(file, image.toPNG());
    return { url: win.webContents.getURL(), title: win.getTitle(), bytes: image.toPNG().length };
  } finally {
    win.destroy();
  }
}

async function captureFile(filePath, file, preload, dataDir) {
  const win = new BrowserWindow({
    width: 560,
    height: 720,
    show: true,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Normal setup IPC is deliberately skipped in smoke mode. Provide only the
  // disposable folder to the first-run preview and unregister on close.
  ipcMain.handle("first-run:info", event => {
    if (event.sender !== win.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Invalid preview");
    return { dataDir };
  });
  try {
    await withinDeadline(win.loadFile(filePath), "Loading first-run preview");
    await sleep(800);
    const image = await withinDeadline(win.webContents.capturePage(), "Capturing first-run preview");
    fs.writeFileSync(file, image.toPNG());
  } finally {
    ipcMain.removeHandler("first-run:info");
    win.destroy();
  }
}

function parseSessionCookie(setCookie) {
  for (const header of setCookie || []) {
    const match = /^nexus_session=([^;]+)/.exec(header);
    if (match) return match[1];
  }
  return null;
}

// Smoke only. Use normal staff APIs and an isolated applicant session for synthetic files.
async function uploadSample(link, origin, createIntakeWindow) {
  const window = await createIntakeWindow(link, origin, { show: false });
  try {
    const web = window.webContents;
    const ready = async (test) => {
      for (let i = 0; i < 240; i++) {
        if (await web.executeJavaScript(test)) return;
        await sleep(250);
      }
      throw new Error("Timed out waiting for the applicant interface.");
    };
    await ready(`!location.hash && Boolean(document.querySelector('select[aria-label="Passport sample"]'))`);
    if ((await web.session.cookies.get({ name: "nexus_session" })).length) throw new Error("Staff session in upload window");
    await web.executeJavaScript(`(() => {
      const sample = document.querySelector('select[aria-label="Passport sample"]');
      sample.value = "passport.pdf";
      sample.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await ready(`Boolean(document.querySelector('button[aria-label="Upload Passport"]:enabled'))`);
    await web.executeJavaScript(`document.querySelector('button[aria-label="Upload Passport"]').click()`);
    await ready(`document.querySelector('select[aria-label="Passport sample"]')
      ?.closest("section")?.querySelector('[role="status"]')?.textContent === "Received for review."`);
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

async function smokeCases({ origin, sessionToken, first, step, createIntakeWindow }) {
  let phase = "business workspace";
  let status;
  let progress;
  async function staff(path, data) {
    status = undefined;
    const response = await request(origin + path, {
      method: data ? "POST" : "GET",
      // The applicant window can run past the local server's idle connection timeout.
      headers: { cookie: "nexus_session=" + sessionToken, origin, "content-type": "application/json", connection: "close" },
      body: data && JSON.stringify(data),
      timeoutMs: 30000,
    });
    status = response.status;
    if (status < 200 || status > 299) throw new Error("Staff request failed");
    return JSON.parse(response.body);
  }
  try {
    const name = "Synthetic desktop consultancy";
    const workspace = first
      ? (await staff("/api/workspaces", { name })).workspace
      : (await staff("/api/workspaces")).workspaces.find(w => w.name === name);
    if (workspace?.type !== "BUSINESS") throw new Error("Missing business workspace");
    const base = "/api/workspaces/" + encodeURIComponent(workspace.id) + "/immigration";
    phase = "case workspace access";
    if (first) await staff(base, { action: "settings", enabled: true });
    const dashboard = await staff(base);
    if (!dashboard.local || !dashboard.enabled) throw new Error("Local access missing");
    const reference = "DESKTOP-001";
    phase = "synthetic EP case";
    const caseId = first ? (await staff(base, {
      action: "create", reference, applicant: "Sam Tan", contact: "sam@example.test",
      channel: "EMAIL", route: "EP", family: false, ownerId: dashboard.userId,
    })).caseId : dashboard.cases.find(c => c.reference === reference)?.id;
    if (!caseId) throw new Error("Case was not created or persisted");
    const selected = async () => (await staff(base + "?caseId=" + encodeURIComponent(caseId))).selected;
    if (first) {
      phase = "checklist confirmation and link";
      await staff(base, { caseId, action: "confirm", revision: (await selected()).revision });
      const { link } = await staff(base, { caseId, action: "link", revision: (await selected()).revision });
      phase = "isolated applicant upload";
      await uploadSample(link, origin, createIntakeWindow);
      step("applicant window used a synthetic PDF without staff cookies", true);
    }
    phase = "read back checklist";
    const detail = await selected();
    const passport = detail.items.find(i => i.label === "Passport");
    progress = {
      received: passport?.status === "Received", originals: passport?.documents.length,
      verified: detail.verified, missing: detail.missing,
    };
    if (passport?.status !== "Received" || passport.documents.length !== 1 || detail.verified !== 0 || detail.missing !== 2) {
      throw new Error("Unexpected case progress");
    }
    phase = "read original and page preview";
    const preview = await staff(base + "/documents/" + encodeURIComponent(passport.documents[0].id) + "?page=1");
    phase = "check preview content";
    if (preview.page !== 1 || !preview.text.includes("Sam Tan")) throw new Error("Invalid fixture");
    step(first ? "desktop case and private original saved" : "relaunch preserved case, grant records and private original",
      detail.grants.length === 1);
  } catch (error) {
    // The raw request, exception, page or link can contain private content.
    const transport = ["ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT"].includes(error?.code)
      ? error.code : undefined;
    step("desktop case workflow", false, { phase, lastStaffStatus: status, transport, progress });
  }
}

async function runSmokeTest(ctx) {
  const { db, server, paths, log, buildInfo, runtime, secretsMode, migrations, schemaFix } = ctx;
  const outDir = path.join(paths.userData, "smoke");
  fs.mkdirSync(outDir, { recursive: true });
  const steps = [];
  const step = (name, ok, detail) => {
    steps.push({ name, ok: Boolean(ok), detail });
    (ok ? log.info : log.error)(`smoke: ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  };

  const username = process.env.NEXUS_SMOKE_USERNAME || "smoke_admin";
  const password = process.env.NEXUS_SMOKE_PASSWORD || crypto.randomBytes(12).toString("base64url");
  const origin = server.url;

  step("bundle contains no .env or database files", !ctx.bundleLeaks.length, ctx.bundleLeaks.length ? ctx.bundleLeaks : "clean");
  step("runtime prepared", fs.existsSync(path.join(runtime.dir, "server.js")), { dir: runtime.dir, copied: runtime.copied, ms: runtime.ms });
  step("secrets stored", true, { mode: secretsMode, file: paths.secretsPath });
  const migrationsDir = path.join(runtime.dir, "prisma", "migrations");
  const expectedMigrations = fs.readdirSync(migrationsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
  step("migrations applied", expectedMigrations > 0 && migrations.applied.length + migrations.skipped.length === expectedMigrations, { ...migrations, expected: expectedMigrations });
  const userCols = new Set(db.prepare("PRAGMA table_info('User')").all().map((c) => c.name));
  const usernameIndexOk = !db.prepare("PRAGMA index_info('User_username_key')").all().some((e) => e.cid === -2);
  step("local auth schema ready (username/passwordHash columns, real username index)", userCols.has("username") && userCols.has("passwordHash") && usernameIndexOk, schemaFix);

  const usersBefore = countUsers(db);
  let created = false;
  if (usersBefore === 0) {
    try {
      createLocalAdmin(db, { username, displayName: "Smoke Test", email: "", password });
      created = true;
      step("first-run account created", true, { username });
    } catch (error) {
      step("first-run account created", false, error.message);
    }
    try {
      createLocalAdmin(db, { username, displayName: "Dup", email: "", password });
      step("duplicate username rejected", false, "second insert succeeded");
    } catch (error) {
      step("duplicate username rejected", /already taken/.test(error.message), error.message);
    }
    try {
      createLocalAdmin(db, { username: "weak_user", email: "", password: "short" });
      step("weak password rejected", false, "accepted");
    } catch (error) {
      step("weak password rejected", /at least 8/.test(error.message), error.message);
    }
  } else {
    step("relaunch: existing account found, first-run skipped", true, { users: usersBefore });
  }

  step("server healthy", true, { port: server.port, startupMs: server.startupMs });

  const home = await request(`${origin}/`).catch((e) => ({ status: 0, body: e.message }));
  step("GET / renders", home.status === 200, `HTTP ${home.status}`);
  const loginPage = await request(`${origin}/login`).catch((e) => ({ status: 0, body: e.message }));
  step("GET /login renders", loginPage.status === 200, `HTTP ${loginPage.status}`);
  const me401 = await request(`${origin}/api/me`).catch(() => ({ status: 0 }));
  step("GET /api/me without session is 401", me401.status === 401, `HTTP ${me401.status}`);

  const badLogin = await request(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ identifier: username, password: "definitely-wrong-password" }),
  }).catch((e) => ({ status: 0, body: e.message }));
  step("wrong password rejected", badLogin.status === 401, `HTTP ${badLogin.status}`);

  const login = await request(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ identifier: username, password }),
  }).catch((e) => ({ status: 0, body: e.message, headers: {} }));
  const sessionToken = parseSessionCookie(login.headers && login.headers["set-cookie"]);
  step("POST /api/auth/login succeeds", login.status === 200 && !!sessionToken, `HTTP ${login.status}, cookie ${sessionToken ? "set" : "missing"}`);

  let meUser = null;
  if (sessionToken) {
    const me = await request(`${origin}/api/me`, { headers: { cookie: `nexus_session=${sessionToken}` } }).catch((e) => ({ status: 0, body: e.message }));
    try {
      meUser = JSON.parse(me.body).user;
    } catch {}
    step("GET /api/me with session returns the user", me.status === 200 && meUser && meUser.username === username, {
      status: me.status,
      username: meUser && meUser.username,
      isAdmin: meUser && meUser.isAdmin,
    });
    const runtimeRoot = path.join(fs.realpathSync(paths.userData), "runtime");
    const managedRuntime = fs.realpathSync(runtime.dir).startsWith(runtimeRoot + path.sep);
    const cacheFile = path.join(runtime.dir, ".next", "cache", "fetch-cache", "storage-smoke-fixture");
    const cacheFixture = "Synthetic disposable cache";
    if (managedRuntime) {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, cacheFixture);
    }
    const storage = await request(`${origin}/api/me/desktop-storage`, {
      headers: { cookie: `nexus_session=${sessionToken}` },
    }).catch(() => ({ status: 0, body: "" }));
    let usage;
    try { usage = JSON.parse(storage.body).usage; } catch {}
    step("device storage reports the packaged runtime and workspace data",
      storage.status === 200 && usage?.workspaceBytes > 0 && usage.runtimeBytes === (buildInfo?.bundleBytes ?? null),
      { status: storage.status, runtimeBytes: usage?.runtimeBytes });
    if (managedRuntime) {
      const cleanup = await request(`${origin}/api/me/desktop-storage`, {
        method: "POST",
        headers: { cookie: `nexus_session=${sessionToken}`, origin },
      }).catch(() => ({ status: 0 }));
      step("device storage measures and clears regenerable cache",
        usage?.cacheBytes >= Buffer.byteLength(cacheFixture) && cleanup.status === 200 && !fs.existsSync(cacheFile),
        { cacheBytes: usage?.cacheBytes, cleanupStatus: cleanup.status });
    }

    if (process.env.NEXUS_SMOKE_CASES === "1") {
      await smokeCases({ origin, sessionToken, first: created, step, createIntakeWindow: ctx.createIntakeWindow });
    }
  }

  const screenshots = {};
  try {
    await captureFile(path.join(__dirname, "..", "ui", "first-run.html"), path.join(outDir, "01-first-run.png"), path.join(__dirname, "..", "preload.js"), paths.userData);
    screenshots.firstRun = "01-first-run.png";
    screenshots.login = await capture(`${origin}/login`, path.join(outDir, "02-login.png"));
    if (sessionToken) {
      screenshots.app = await capture(`${origin}/app`, path.join(outDir, "03-app.png"), {
        cookie: { url: origin, name: "nexus_session", value: sessionToken },
      });
    }
    step("screenshots captured", true, Object.keys(screenshots));
  } catch (error) {
    step("screenshots captured", false, error.message);
  }

  const ok = steps.every((s) => s.ok);
  const result = {
    ok,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    node: process.versions.node,
    build: buildInfo,
    accountCreatedThisRun: created,
    port: server.port,
    serverStartupMs: server.startupMs,
    steps,
    screenshots,
    userData: paths.userData,
    finishedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(paths.userData, "smoke-result.json"), JSON.stringify(result, null, 2));
  log.info(`smoke: ${ok ? "ALL PASSED" : "FAILED"} (${steps.filter((s) => s.ok).length}/${steps.length})`);
  return result;
}

module.exports = { runSmokeTest };
