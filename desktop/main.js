"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { app, dialog, globalShortcut, ipcMain, session, shell } = require("electron");

const log = require("./lib/log");
const { getPaths } = require("./lib/paths");
const { loadConfig } = require("./lib/config");
const { loadOrCreateSecrets, mergeConnectorSecrets, CONNECTOR_KEYS } = require("./lib/secrets");
const { readConnectorEnv, removeConnectorEnv } = require("./lib/connector-env");
const { openDb, ensureLocalAuthSchema, countUsers, createLocalAdmin, saveUsageConsent } = require("./lib/db");
const { runMigrations } = require("./lib/migrate");
const { ensureRuntime, readBuildInfo, waitForBundle } = require("./lib/runtime");
const { startServer } = require("./lib/server");
const windows = require("./lib/windows");
const { createTray, startedHidden } = require("./lib/tray");
const { LicenseManager } = require("./lib/license");
const trialNudge = require("./lib/trial-nudge");
const { createUpdateController, updateBlocker, safeReason } = require("./lib/updater");

const APP_NAME = "NEXUS AI OS";
const ENTRY_PATH = "/app";
const SMOKE = process.argv.includes("--smoke-test") || process.env.NEXUS_DESKTOP_SMOKE === "1";

if (SMOKE && !require("./lib/smoke-profile").isSmokeProfile(process.env.NEXUS_DESKTOP_USER_DATA)) {
  console.error("Smoke tests require a disposable profile. Use npm run desktop:smoke.");
  process.exit(2);
}
if (SMOKE) delete process.env.NEXUS_DESKTOP_RUN_IN_PLACE;

app.setName(APP_NAME);
if (process.env.NEXUS_DESKTOP_USER_DATA) {
  app.setPath("userData", path.resolve(process.env.NEXUS_DESKTOP_USER_DATA));
} else {
  app.setPath("userData", path.join(app.getPath("appData"), APP_NAME));
}

const state = {
  server: null,
  stopping: null,
  starting: null,
  db: null,
  mainWindow: null,
  splash: null,
  firstRun: null,
  paths: null,
  license: null,
  licenseWindow: null,
  entitlement: null,
  startApp: null,
  recheckTimer: null,
  tray: null,
  trayHintShown: false,
  updates: null,
};

const LICENSE_RECHECK_MS = 6 * 60 * 60 * 1000;

function fail(title, error) {
  log.error(title, error);
  if (!SMOKE) {
    dialog.showErrorBox(title, `${error.message || error}\n\nLog file: ${log.file || "(not created)"}`);
  }
  shutdown();
  app.exit(1);
}

function stopServer() {
  if (state.server) {
    const server = state.server;
    state.server = null;
    state.stopping = server.stop().finally(() => { state.stopping = null; });
  }
  return state.stopping;
}

function shutdown() {
  const stopped = stopServer();
  if (state.db) {
    try {
      state.db.close();
    } catch {}
    state.db = null;
  }
  return stopped;
}

/** Files the packaged bundle must never contain; checked at every launch and reported in smoke runs. */
function findBundleLeaks(sourceAppDir) {
  const leaks = [];
  for (const rel of [".env", ".env.local", ".env.production", "nexus-oauth.json", "case-files", "drive-ids", "prisma/nexus.db", "prisma/nexus-ai-settings.json"]) {
    if (fs.existsSync(path.join(sourceAppDir, rel))) leaks.push(rel);
  }
  return leaks;
}

/**
 * Moves connector OAuth client credentials from an optional plain connectors.env file into
 * secrets.enc, then deletes the plain file. Logs key names only, never values.
 */
async function importConnectorEnv(paths, secrets) {
  const parsed = readConnectorEnv(paths.connectorEnvPath);
  if (!parsed) return secrets;
  if (parsed.ignoredKeys.length) log.warn(`connectors.env: ignored unsupported keys ${parsed.ignoredKeys.join(", ")}`);
  const importedKeys = Object.keys(parsed.accepted);
  if (importedKeys.length === 0) {
    log.warn("connectors.env: no supported keys found, file left in place");
    return secrets;
  }
  const merged = await mergeConnectorSecrets(paths.secretsPath, secrets, parsed.accepted);
  removeConnectorEnv(paths.connectorEnvPath);
  log.info(`connectors.env: imported ${merged.importedKeys.join(", ")} into secrets.enc and removed the plain file`);
  return merged.secrets;
}

function trialTitle() {
  const e = state.entitlement;
  if (!e || e.mode !== "trial") return null;
  const days = Math.max(0, Math.ceil((e.msLeft || 0) / 86400000));
  return `NEXUS AI OS (free trial, ${days} day${days === 1 ? "" : "s"} left)`;
}

/** In the last 2 days of the trial, a friendly note with a Buy button, at most once a day. */
async function maybeShowTrialNudge() {
  try {
    if (!state.paths || !state.mainWindow || state.mainWindow.isDestroyed()) return;
    const file = path.join(state.paths.userData, "trial-nudge.json");
    if (!trialNudge.shouldNudge(state.entitlement, trialNudge.readLastShown(file))) return;
    trialNudge.writeLastShown(file);
    const text = trialNudge.nudgeText(state.entitlement);
    const { response } = await dialog.showMessageBox(state.mainWindow, {
      type: "info",
      title: text.title,
      message: text.message,
      detail: text.detail,
      buttons: text.buttons,
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0 && state.license) await shell.openExternal(state.license.checkoutUrl());
  } catch (error) {
    log.warn(`trial note: not shown (${error.message})`);
  }
}

function openLicenseWindow() {
  if (state.licenseWindow && !state.licenseWindow.isDestroyed()) {
    state.licenseWindow.focus();
    return;
  }
  const licenseWindow = windows.createLicenseWindow();
  state.licenseWindow = licenseWindow;
  licenseWindow.on("closed", () => {
    if (state.licenseWindow !== licenseWindow) return;
    state.licenseWindow = null;
    // Closing the lock screen without a license quits the app.
    if (!state.server && !state.mainWindow) app.quit();
  });
}

function lockApp(reason) {
  log.warn(`license: locking app (${reason})`);
  // Create the lock screen first. Closing the last window would otherwise quit.
  openLicenseWindow();
  stopServer();
  // Normal close handlers hide the workspace and chat in the tray. A locked
  // session must remove every workspace window, including open upload popups.
  windows.closeWorkspaceWindows(state.licenseWindow);
  state.mainWindow = state.chatWindow = state.firstRun = null;
}

async function recheckLicense() {
  if (!state.license) return;
  try {
    state.entitlement = await state.license.evaluate();
    log.info(`license: recheck mode=${state.entitlement.mode}`);
    if (state.entitlement.mode === "locked" && state.server) lockApp(state.entitlement.reason);
    const title = trialTitle();
    if (title && state.mainWindow && !state.mainWindow.isDestroyed()) state.mainWindow.setTitle(title);
    await maybeShowTrialNudge();
  } catch (error) {
    log.warn(`license: recheck failed (${error.message})`);
  }
}

function registerLicenseIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    if (!state.licenseWindow || state.licenseWindow.isDestroyed() ||
        event.sender !== state.licenseWindow.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("The license window is unavailable.");
    }
    return fn(event, ...args);
  });
  handle("license:status", () => state.license.summary(state.entitlement));
  handle("license:buy", async () => {
    await shell.openExternal(state.license.checkoutUrl());
    return { ok: true };
  });
  handle("license:portal", async () => {
    const r = await state.license.portalUrl();
    if (r.ok) await shell.openExternal(r.url);
    return r.ok ? { ok: true } : r;
  });
  handle("license:deactivate", async () => {
    const r = await state.license.deactivate();
    if (r.ok) await recheckLicense();
    return r;
  });
  handle("license:activate", async (_event, key) => {
    const r = await state.license.activate(key);
    if (!r.ok) return r;
    state.entitlement = r.status;
    if (!state.server && state.startApp) {
      setTimeout(() => {
        state.startApp().catch((error) => fail("NEXUS could not start", error));
      }, 800);
    }
    if (state.mainWindow && !state.mainWindow.isDestroyed()) state.mainWindow.setTitle(APP_NAME);
    return { ok: true, status: state.license.summary(state.entitlement) };
  });
  handle("license:close", () => {
    if (state.licenseWindow && !state.licenseWindow.isDestroyed()) state.licenseWindow.close();
    return { ok: true };
  });
}

/**
 * Automatic updates (installed Windows app only). Checks shortly after start and every few hours,
 * downloads in the background and asks before restarting. Never stops NEXUS on a failed check.
 */
function startUpdates() {
  if (state.updates) return;
  let config;
  if (app.isPackaged && !SMOKE && process.platform === "win32") {
    try {
      const file = path.join(process.resourcesPath, "app-update.yml");
      config = require("js-yaml").load(fs.readFileSync(file, "utf8"));
    } catch {
      log.warn("update: packaged release configuration missing or unreadable");
    }
  }
  const blocker = updateBlocker({ isPackaged: app.isPackaged, smoke: SMOKE, config });
  let updater = null;
  let reason = blocker;
  if (!blocker) {
    try {
      updater = require("electron-updater").autoUpdater;
    } catch (error) {
      reason = `updater not available (${safeReason(error)})`;
    }
  }
  state.updates = createUpdateController({
    updater,
    disabledReason: reason,
    dialog,
    log,
    getWindow: () => state.mainWindow,
    currentVersion: app.getVersion(),
  });
  state.updates.start();
}

function checkForUpdatesNow() {
  if (state.updates) void state.updates.checkNow();
}

function showMainWindow() {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    if (state.mainWindow.isMinimized()) state.mainWindow.restore();
    state.mainWindow.show();
    state.mainWindow.focus();
  } else if (state.licenseWindow && !state.licenseWindow.isDestroyed()) {
    state.licenseWindow.show();
    state.licenseWindow.focus();
  } else if (state.firstRun && !state.firstRun.isDestroyed()) {
    state.firstRun.show();
    state.firstRun.focus();
  } else if (state.server) {
    openMainWindow();
  }
}

function ensureTray() {
  if (state.tray || SMOKE) return;
  try {
    state.tray = createTray({
      appName: APP_NAME,
      onOpen: showMainWindow,
      onQuit: () => {
        app.isQuitting = true;
        app.quit();
      },
      log,
    });
  } catch (error) {
    log.warn(`tray: not available (${error.message}); closing the window quits NEXUS`);
  }
}

const CHAT_SHORTCUT = "CommandOrControl+Shift+Space";

/** Ctrl+Shift+Space anywhere: show the quick chat pop-up, or hide it if it is already in front. */
function toggleChatWindow() {
  if (!state.server || app.isQuitting) return;
  if (!state.chatWindow || state.chatWindow.isDestroyed()) {
    state.chatWindow = windows.createChatWindow(`${state.server.url}/app/chat`, state.server.url);
    const chat = state.chatWindow;
    chat.once("ready-to-show", () => {
      if (chat.isDestroyed() || state.chatWindow !== chat) return;
      chat.show();
      chat.focus();
    });
    return;
  }
  if (state.chatWindow.isVisible() && state.chatWindow.isFocused()) {
    state.chatWindow.hide();
    return;
  }
  state.chatWindow.show();
  state.chatWindow.focus();
}

function registerChatShortcut() {
  if (state.chatShortcutRegistered) return;
  try {
    state.chatShortcutRegistered = globalShortcut.register(CHAT_SHORTCUT, toggleChatWindow);
    if (!state.chatShortcutRegistered) log.warn(`chat: ${CHAT_SHORTCUT} is used by another app; the pop-up chat shortcut is off`);
  } catch (error) {
    log.warn(`chat: shortcut not registered (${error.message})`);
  }
}

function openMainWindow({ hidden = false } = {}) {
  if (!state.server || app.isQuitting || state.entitlement?.mode === "locked") return;
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    showMainWindow();
    return;
  }
  ensureTray();
  registerChatShortcut();
  state.mainWindow = windows.createMainWindow(`${state.server.url}${ENTRY_PATH}`, state.server.url, { show: !hidden || !state.tray });
  // With a tray, closing the window keeps NEXUS running so scheduled reels still post.
  state.mainWindow.on("close", (event) => {
    if (app.isQuitting || !state.tray) return;
    event.preventDefault();
    state.mainWindow.hide();
    if (!state.trayHintShown && process.platform === "win32") {
      state.trayHintShown = true;
      state.tray.displayBalloon({
        title: APP_NAME,
        content: "NEXUS is still running to post your scheduled reels. Right-click the tray icon to quit.",
      });
    }
  });
  const title = trialTitle();
  if (title) {
    state.mainWindow.on("page-title-updated", (event) => event.preventDefault());
    state.mainWindow.setTitle(title);
    // Give the window a moment to appear before the trial note.
    setTimeout(() => void maybeShowTrialNudge(), 8000);
  }
  if (state.licenseWindow && !state.licenseWindow.isDestroyed()) {
    const lw = state.licenseWindow;
    state.licenseWindow = null;
    setTimeout(() => {
      if (!lw.isDestroyed()) lw.close();
    }, 1500);
  }
  state.mainWindow.on("closed", () => {
    state.mainWindow = null;
  });
  // An update that finished while NEXUS was in the tray is offered when the window shows.
  state.mainWindow.on("show", () => {
    if (state.updates) state.updates.onWindowShown();
  });
  if (state.firstRun && !state.firstRun.isDestroyed()) {
    const firstRun = state.firstRun;
    state.firstRun = null;
    setTimeout(() => {
      if (!firstRun.isDestroyed()) firstRun.close();
    }, 1200);
  }
}

/**
 * Signs the just-created owner in through the app's own sign-in route, using the window session so
 * the session cookie lands where the main window reads it. Any failure only means the normal sign-in
 * page shows, as before. The password is never logged.
 */
async function signInNewOwner(username, password) {
  try {
    if (!username || typeof password !== "string" || !password) return false;
    const res = await session.defaultSession.fetch(`${state.server.url}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: username, password }),
    });
    log.info(`first-run: automatic sign-in ${res.ok ? "done" : `not done (HTTP ${res.status})`}`);
    return res.ok;
  } catch (error) {
    log.warn(`first-run: automatic sign-in not done (${error.message})`);
    return false;
  }
}

function registerFirstRunIpc() {
  ipcMain.handle("first-run:info", (event) => {
    if (!state.firstRun || state.firstRun.isDestroyed() || event.sender !== state.firstRun.webContents ||
        event.senderFrame !== event.sender.mainFrame) throw new Error("Initial setup is unavailable.");
    return { appName: APP_NAME, dataDir: state.paths.userData };
  });
  ipcMain.handle("first-run:create-account", async (event, payload) => {
    if (!state.firstRun || state.firstRun.isDestroyed() || event.sender !== state.firstRun.webContents ||
        event.senderFrame !== event.sender.mainFrame || countUsers(state.db) !== 0) {
      return { ok: false, error: "Initial account setup is unavailable." };
    }
    try {
      const user = createLocalAdmin(state.db, payload || {});
      log.info(`first-run: created local owner account "${user.username}"`);
      let usageConsentSaved = true;
      try {
        const consent = Boolean(payload && payload.usageConsent === true);
        saveUsageConsent(state.db, consent);
        log.info(`first-run: anonymous usage steps ${consent ? "on" : "off"}`);
      } catch (error) {
        usageConsentSaved = false;
        log.warn(`first-run: could not save the usage-steps answer (${error.message})`);
      }
      // Sign the new person in straight away so they never have to type the password a second time.
      const signedIn = await signInNewOwner(user.username, payload && payload.password);
      setTimeout(openMainWindow, 600);
      return { ok: true, username: user.username, signedIn, usageConsentSaved };
    } catch (error) {
      log.warn(`first-run: rejected account (${error.message})`);
      return { ok: false, error: error.message };
    }
  });
}

async function boot() {
  state.paths = getPaths();
  const paths = state.paths;
  fs.mkdirSync(paths.userData, { recursive: true });
  log.init(paths.logsDir);
  log.info(`${APP_NAME} starting. packaged=${app.isPackaged} electron=${process.versions.electron} node=${process.versions.node} userData=${paths.userData}`);

  const config = loadConfig(paths.configPath);

  if (!SMOKE) state.splash = windows.createSplash();
  const setStatus = (text) => {
    log.info(`status: ${text}`);
    if (state.splash) state.splash.setStatus(text);
  };

  // NEXUS can be opened while the installer is still writing the app. Nothing is read or copied
  // from the installed bundle until every file on its list is in place.
  const source = await waitForBundle({ sourceAppDir: paths.sourceAppDir, packaged: app.isPackaged, log, onStatus: setStatus });
  const buildInfo = readBuildInfo(paths.sourceAppDir);
  const bundleLeaks = findBundleLeaks(paths.sourceAppDir);
  if (bundleLeaks.length) throw new Error(`bundle contains files that must not ship: ${bundleLeaks.join(", ")}`);
  log.info(`build ${buildInfo.buildId} (app ${buildInfo.appVersion || "?"}) from ${paths.sourceAppDir}`);

  const runtime = await ensureRuntime({
    sourceAppDir: paths.sourceAppDir,
    runtimeRoot: paths.runtimeRoot,
    buildId: buildInfo.buildId,
    log,
    onStatus: setStatus,
    packaged: app.isPackaged,
    source,
  });
  if (runtime.repaired.length > 0) log.warn(`runtime: ${runtime.repaired.length} file(s) were restored in the runtime copy on this launch`);

  setStatus("Loading local secrets…");
  const loaded = await loadOrCreateSecrets(paths.secretsPath);
  let secrets = loaded.secrets;
  const secretsMode = loaded.mode;
  log.info(`secrets: ${loaded.created ? "created" : "loaded"} (${secretsMode})`);
  if (secretsMode === "plain") log.warn("secrets: OS keychain unavailable, secrets.enc is stored without encryption (file permissions only)");
  if (secretsMode === "plain" && fs.existsSync(paths.connectorEnvPath)) {
    log.warn("connectors.env: import deferred until the OS keychain is available");
    if (!SMOKE) dialog.showMessageBoxSync({
      type: "warning",
      message: "Connector credentials have not been imported.",
      detail: "The OS keychain is unavailable. Your original connectors.env is unchanged. Unlock the keychain and restart NEXUS to finish setup.",
    });
  } else {
    secrets = await importConnectorEnv(paths, secrets);
  }
  const activeConnectorKeys = CONNECTOR_KEYS.filter((key) => Boolean(secrets[key]));
  log.info(`connectors: ${activeConnectorKeys.length ? `${activeConnectorKeys.join(", ")} configured` : "no OAuth client credentials configured"}`);

  setStatus("Preparing database…");
  const migrations = await runMigrations({ runtimeDir: runtime.dir, dbPath: paths.dbPath, log });
  log.info(`migrate: applied ${migrations.applied.length}, already present ${migrations.skipped.length}`);
  state.db = openDb(paths.dbPath);
  const schemaFix = ensureLocalAuthSchema(state.db, log);

  if (!SMOKE) {
    setStatus("Checking license…");
    state.license = new LicenseManager({ userData: paths.userData, log, appVersion: buildInfo.appVersion });
    registerLicenseIpc();
    state.entitlement = await state.license.evaluate();
    log.info(`license: mode=${state.entitlement.mode}${state.entitlement.provisional ? " (provisional, offline)" : ""}`);
    const { hostedCasesUrl } = (await import("./lib/hosted-cases.js")).default;
    const cases = hostedCasesUrl(process.env);
    if (process.env.NEXUS_CASE_REMOTE === "on" && !cases) log.warn("Hosted case link unavailable. Check the enabled flag and configured HTTPS origin.");
    windows.buildMenu({
      onHostedCases: cases ? async () => {
        if (!state.server || state.entitlement?.mode === "locked") return;
        try { await shell.openExternal(cases); }
        catch { dialog.showErrorBox(APP_NAME, "Could not open the hosted workspace in your browser."); }
      } : undefined,
      onOpenData: () => shell.openPath(paths.userData),
      onOpenLogs: () => shell.openPath(paths.logsDir),
      onLicense: () => openLicenseWindow(),
      onCheckUpdates: checkForUpdatesNow,
    });
    state.recheckTimer = setInterval(recheckLicense, LICENSE_RECHECK_MS);
    startUpdates();
  }

  state.startApp = async () => {
    if (state.stopping) await state.stopping;
    if (state.server || app.isQuitting || state.entitlement?.mode === "locked") return;
    if (!state.starting) {
      state.starting = startAppServer({ paths, runtime, secrets, config, buildInfo, migrations, schemaFix, bundleLeaks, secretsMode, setStatus })
        .finally(() => { state.starting = null; });
    }
    await state.starting;
  };

  if (!SMOKE && state.entitlement && state.entitlement.mode === "locked") {
    if (state.splash) {
      state.splash.close();
      state.splash = null;
    }
    openLicenseWindow();
    return;
  }

  await state.startApp();
}

async function startAppServer({ paths, runtime, secrets, config, buildInfo, migrations, schemaFix, bundleLeaks, secretsMode, setStatus }) {
  setStatus("Starting NEXUS…");
  // The app server needs the device id and license key to request temporary media
  // upload links (Instagram publishing) from the license server.
  const licenseEnv = state.license
    ? {
        NEXUS_DEVICE_ID: state.license.deviceId,
        ...(state.license.state.licenseKey ? { NEXUS_LICENSE_KEY: state.license.state.licenseKey } : {}),
      }
    : {};
  state.server = await startServer({
    runtimeDir: runtime.dir,
    dbPath: paths.dbPath,
    secrets: { ...secrets, ...licenseEnv, NEXUS_APP_VERSION: String(buildInfo.appVersion || "dev") },
    preferredPort: config.preferredPort,
    startTimeoutMs: config.serverStartTimeoutMs,
    logFile: path.join(paths.logsDir, "server.log"),
    log,
  });
  if (app.isQuitting || state.entitlement?.mode === "locked") {
    await stopServer();
    return;
  }
  const serverForExit = state.server;
  serverForExit.child.on("exit", () => {
    if (!app.isQuitting && !SMOKE && state.server === serverForExit) {
      const message = `The NEXUS server stopped unexpectedly. See ${path.join(paths.logsDir, "server.log")}`;
      log.error(message);
      dialog.showErrorBox(APP_NAME, message);
      app.quit();
    }
  });

  if (SMOKE) {
    const { runSmokeTest } = require("./lib/smoke");
    const result = await runSmokeTest({ createIntakeWindow: windows.createIntakeWindow, db: state.db, server: state.server, paths, log, buildInfo, runtime, secretsMode, migrations, schemaFix, bundleLeaks });
    await shutdown();
    app.exit(result.ok ? 0 : 1);
    return;
  }

  if (!state.license) {
    windows.buildMenu({
      onOpenData: () => shell.openPath(paths.userData),
      onOpenLogs: () => shell.openPath(paths.logsDir),
      onCheckUpdates: checkForUpdatesNow,
    });
    startUpdates();
  }
  if (!state.firstRunIpcRegistered) {
    registerFirstRunIpc();
    state.firstRunIpcRegistered = true;
  }

  if (countUsers(state.db) === 0) {
    log.info("first-run: no accounts yet, showing setup window");
    state.firstRun = windows.createFirstRunWindow();
  } else {
    openMainWindow({ hidden: startedHidden() });
  }
  if (state.splash) {
    state.splash.close();
    state.splash = null;
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
      showMainWindow();
      return;
    }
    const target = state.firstRun || state.licenseWindow;
    if (target && !target.isDestroyed()) {
      if (target.isMinimized()) target.restore();
      target.focus();
    }
  });

  app.whenReady().then(() => boot().catch((error) => fail(`${APP_NAME} could not start`, error)));

  app.on("window-all-closed", () => {
    // The smoke test opens and closes windows while the server keeps running.
    if (!SMOKE) app.quit();
  });
  app.on("will-quit", () => {
    try {
      globalShortcut.unregisterAll();
    } catch {
      // Already gone.
    }
  });
  if (!SMOKE) app.on("activate", showMainWindow);
  app.on("before-quit", (event) => {
    app.isQuitting = true;
    if (state.updates) state.updates.stop();
    // Keep the single-instance lock until the local server has drained.
    const stopped = shutdown();
    if (stopped) {
      event.preventDefault();
      if (!state.quitPending) {
        state.quitPending = true;
        stopped.then(() => app.quit());
      }
    }
  });
  process.on("exit", shutdown);
  process.on("uncaughtException", (error) => fail(`${APP_NAME} hit an unexpected error`, error));
  process.on("unhandledRejection", (reason) => fail(`${APP_NAME} hit an unexpected error`, reason instanceof Error ? reason : new Error(String(reason))));
}
