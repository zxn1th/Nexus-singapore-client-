import { app, BrowserWindow, dialog, Menu } from "electron";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import paths from "../lib/paths.js";
import runtime from "../lib/runtime.js";
import migrations from "../lib/migrate.js";
import database from "../lib/db.js";
import server from "../lib/server.js";
import windows from "../lib/windows.js";
import { intakeTarget } from "../lib/hosted-cases.js";
import { syntheticEnvironment } from "./fixtures.mjs";

// This bundle launches only the existing synthetic web evaluation. The licensed
// desktop application has a different entry point, identifier and profile.
const { nexusDemoName } = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), "package.json"), "utf8"));
const name = nexusDemoName === "ksk" ? "Nexus KSK Workflow" : "Nexus Singapore Demo";
app.setName(name);
const profile =
  app.commandLine.getSwitchValue("user-data-dir") ||
  path.join(app.getPath("appData"), name);
fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
app.setPath("userData", profile);
let main,
  splash,
  child,
  quitting = false,
  failed = false;
let stage = "opening the local workspace";
const log = { info() {}, warn() {}, error() {} };
const focus = () => {
  const win = main?.isVisible() ? main : splash?.win;
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
};
function fail() {
  if (quitting || failed) return;
  failed = true;
  dialog.showErrorBox(
    name,
    "There was a problem " +
      stage +
      ". Quit and reopen the app. If it persists, check available disk space and reinstall the demo without deleting its saved cases.",
  );
  app.quit();
}
function status(value) {
  stage = value;
  splash.setStatus(value[0].toUpperCase() + value.slice(1) + "…");
}
async function start() {
  splash = windows.createSplash();
  const { sourceAppDir, runtimeRoot } = paths.getPaths();
  const onStatus = (message) => splash.setStatus(message);
  status("checking application files");
  const source = await runtime.waitForBundle({
    sourceAppDir,
    packaged: true,
    log,
    onStatus,
  });
  const { buildId } = runtime.readBuildInfo(sourceAppDir);
  const { dir } = await runtime.ensureRuntime({
    sourceAppDir,
    runtimeRoot,
    buildId,
    packaged: true,
    source,
    log,
    onStatus,
  });
  status("preparing sample records");
  const data = path.join(profile, "evaluation");
  const demo = syntheticEnvironment(data);
  const dbPath = path.join(data, "synthetic.db");
  await migrations.runMigrations({ runtimeDir: dir, dbPath, log });
  const db = database.openDb(dbPath);
  try {
    database.ensureLocalAuthSchema(db, log);
  } finally {
    db.close();
  }
  if (quitting) return;

  const port = await server.choosePort(35413);
  const origin = "http://127.0.0.1:" + port;
  const system = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(HOME|PATH|TMPDIR|LANG|USER|TMP|TEMP)$/.test(key),
    ),
  );
  status("starting the local server");
  child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./serve.mjs", import.meta.url))],
    {
      env: {
        ...system,
        ...demo,
        ELECTRON_RUN_AS_NODE: "1",
        NODE_ENV: "production",
        HOSTNAME: "127.0.0.1",
        PORT: String(port),
        APP_ORIGIN: origin,
        NEXUS_CASE_ORIGIN: origin,
        NEXUS_BRIEF_SCHEDULER: "off",
        NEXUS_BRAIN_FOLDER: "off",
        NEXUS_TELEGRAM_CHAT: "off",
        NEXUS_REEL_AUTO_IMPORT: "off",
        NEXUS_REEL_SCHEDULER: "off",
        NEXUS_PRODUCT_FINDER_SCHEDULER: "off",
      },
      cwd: dir,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    },
  );
  child.on("error", fail);
  child.once("exit", fail);
  let seeded = false;
  child.on("message", (m) => {
    if (m === "seeded") seeded = true;
  });
  const deadline = Date.now() + 180000;
  while (!quitting) {
    if (Date.now() > deadline) throw Error("Startup timeout");
    await delay(300);
    if (!seeded) continue;
    const res = await server
      .request(origin + "/api/ready", { timeoutMs: 2500 })
      .catch(() => null);
    if (res?.status === 200) break;
  }
  if (quitting) return;
  status("opening the synthetic consultancy");
  main = new BrowserWindow({
    width: 1320,
    height: 850,
    minWidth: 360,
    minHeight: 440,
    show: false,
    title: name,
    backgroundColor: "#f3f7f8",
    webPreferences: {
      partition: "synthetic-staff",
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  main.on("closed", () => app.quit());
  const web = main.webContents;
  const isolated = web.session;
  isolated.setPermissionRequestHandler((_contents, _permission, respond) =>
    respond(false),
  );
  isolated.webRequest.onBeforeRequest(({ url }, done) =>
    done({ cancel: new URL(url).origin !== origin }),
  );
  web.on("page-title-updated", (event) => event.preventDefault());
  web.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin || intakeTarget(url, origin))
      event.preventDefault();
  });
  web.setWindowOpenHandler(({ url }) => {
    if (intakeTarget(url, origin)) {
      void windows
        .createIntakeWindow(url, origin)
        .catch(() =>
          dialog.showErrorBox(name, "Reissue the upload link and try again."),
        );
    }
    return { action: "deny" };
  });

  // Only the built-in synthetic account can be used by this endpoint. Its
  // in-memory cookie never enters a URL, renderer script or launch argument.
  const login = await server.request(origin + "/api/demo", {
    method: "POST",
    headers: { origin, "content-length": "0", connection: "close" },
    timeoutMs: 45000,
  });
  const cookie = login.headers["set-cookie"]?.find((value) =>
    value.startsWith("nexus_session="),
  );
  const value = cookie?.match(/^nexus_session=([^;]+)/)?.[1];
  if (login.status !== 303 || !value) throw Error("Demo login unavailable");
  await isolated.cookies.set({
    url: origin,
    name: "nexus_session",
    value,
    path: "/",
    sameSite: "lax",
    httpOnly: true,
  });
  const home = origin + "/app/w/demo-consultancy/immigration";
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: name,
        submenu: [
          { role: "about" },
          { type: "separator" },
          { role: "hide" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          {
            label: "Case overview",
            accelerator: "CmdOrCtrl+Shift+H",
            click: () => {
              void main.loadURL(home);
            },
          },
          { role: "reload" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
  await main.loadURL(home);
  if (new URL(web.getURL()).pathname !== new URL(home).pathname)
    throw Error("Demo session rejected");
  main.show();
  splash.close();
  stage = "running the local server";
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", focus);
  app.on("activate", focus);
  app.on("before-quit", () => {
    quitting = true;
    if (child?.exitCode === null) child.kill();
  });
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(start).catch(fail);
}
