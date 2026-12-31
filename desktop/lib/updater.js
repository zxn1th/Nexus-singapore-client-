"use strict";

// Automatic updates for the installed Windows app.
//
// How it works: NEXUS asks the public GitHub release page (HTTPS only) whether a newer version
// exists, shortly after start and then every few hours. A newer installer downloads quietly in the
// background and is checked against the sha512 in the release's latest.yml before it is used. Then
// NEXUS asks "NEXUS 0.1.x is ready. Restart to update." with Restart now / Later. NEXUS never
// restarts on its own: after "Later" the update is installed the next time the person quits NEXUS.
// A failed check (offline, GitHub busy, rate limit) is written to main.log and nothing else
// happens; NEXUS tries again at the next check.
//
// Release engineering must pin a verified signing identity here and in the
// builder config. Unsigned builds never instantiate the network updater.
const TRUSTED_PUBLISHER = null;

// The decision logic takes its updater, dialog and timers as arguments so it can be tested in
// Node without Electron (npm run test:auto-update).

const os = require("node:os");

/** Where updates come from: the public release repository. The GitHub provider only uses HTTPS. */
const FEED = Object.freeze({ provider: "github", owner: "zxn1th", repo: "Nexus-singapore-client-" });
/** First check a little after start, so opening NEXUS is not slowed down. */
const FIRST_CHECK_DELAY_MS = 45 * 1000;
/** Then every 4 hours while NEXUS runs. */
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const MAX_REASON_LENGTH = 200;
/**
 * electron-updater sends a random per-install id (kept in .updaterId) as the "x-user-staging-id"
 * header on every request to GitHub. NEXUS does not use staged rollouts, so a fixed value is sent
 * instead: GitHub cannot tell one NEXUS install from another by this header.
 */
const STAGING_ID_SENT = "00000000-0000-0000-0000-000000000000";
/** Any Windows or Mac user folder (C:\Users\<name>, C:/Users/<name>, short 8.3 forms, /Users/<name>). */
const USER_FOLDER = /(?:[A-Za-z]:)?[\\/]+Users[\\/]+[^\\/\s"'`<>|]+/gi;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Only HTTPS feeds are accepted. Plain http is allowed for a loopback address only, which is what
 * the local update test uses; nothing outside this computer can be reached that way.
 */
function isFeedSafe(feed) {
  if (!feed || typeof feed !== "object") return false;
  if (feed.provider === "github") return typeof feed.owner === "string" && typeof feed.repo === "string" && !feed.host;
  if (feed.provider !== "generic" || typeof feed.url !== "string") return false;
  let url;
  try {
    url = new URL(feed.url);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
}

/**
 * A short reason for main.log: first line only, no home folder (it holds the Windows user name),
 * nothing that looks like a token or key, and a length cap.
 */
function safeReason(error, homeDir = os.homedir()) {
  let text = "";
  if (error && typeof error === "object") text = error.code ? `${error.code}: ${error.message || ""}` : String(error.message || "");
  else text = String(error ?? "");
  text = text.split(/\r?\n/)[0];
  if (homeDir) {
    // Windows paths are not case-sensitive and may use either slash.
    for (const variant of new Set([homeDir, homeDir.replace(/\\/g, "/")])) {
      text = text.replace(new RegExp(escapeRegExp(variant), "gi"), "~");
    }
  }
  text = text
    .replace(USER_FOLDER, "~")
    .replace(/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [hidden]")
    .replace(/(authorization|token|access_token|api[_-]?key|key|secret|password)(["'\s]*[:=]\s*)(?!(Bearer|Basic|token) \[hidden\])\S+/gi, "$1$2[hidden]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{10,}/g, "[hidden]");
  if (text.length > MAX_REASON_LENGTH) text = `${text.slice(0, MAX_REASON_LENGTH)}…`;
  return text || "unknown reason";
}

/** Passes electron-updater's own messages to main.log through the same filter. */
function makeUpdaterLogger(log) {
  const line = (level) => (message) => log[level](`updater: ${safeReason({ message: String(message) })}`);
  return { info: line("info"), warn: line("warn"), error: line("warn"), debug: () => {} };
}

function readyText(version) {
  return {
    type: "info",
    title: "Update ready",
    message: `NEXUS ${version} is ready. Restart to update.`,
    detail: "Your work, files and settings stay as they are. If you choose Later, NEXUS updates the next time you quit it.",
    buttons: ["Restart now", "Later"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

/**
 * @param {object} o
 * @param {object|null} o.updater electron-updater's autoUpdater, or null when updates are off
 * @param {string|null} o.disabledReason why updates are off (portable copy, not installed, ...)
 * @param {{showMessageBox: Function}} o.dialog
 * @param {{info: Function, warn: Function}} o.log
 * @param {() => object|null} o.getWindow the window a message should belong to, if it is showing
 * @param {string} o.currentVersion
 * @param {object} [o.feed]
 * @param {{setTimeout: Function, setInterval: Function, clearTimeout: Function, clearInterval: Function}} [o.timers]
 */
function createUpdateController({ updater, disabledReason = null, dialog, log, getWindow = () => null, currentVersion = "?", feed = FEED, timers = globalThis, now = Date.now }) {
  const state = {
    enabled: false,
    started: false,
    checking: false,
    checkStartedAt: 0,
    manual: false,
    readyVersion: null,
    promptedVersion: null,
    promptOpen: false,
    pendingPrompt: false,
    installing: false,
    firstTimer: null,
    intervalTimer: null,
  };

  function visibleWindow() {
    try {
      const win = getWindow();
      if (win && !win.isDestroyed() && win.isVisible()) return win;
    } catch {
      // A closed window is the same as no window.
    }
    return null;
  }

  async function info(message, detail) {
    try {
      const win = visibleWindow();
      const options = { type: "info", title: "NEXUS updates", message, detail, buttons: ["OK"], noLink: true };
      await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
    } catch (error) {
      log.warn(`update: message not shown (${safeReason(error)})`);
    }
  }

  /** Asks Restart now / Later. Never restarts without the click. */
  async function promptRestart({ force = false } = {}) {
    const version = state.readyVersion;
    if (!version || state.promptOpen || state.installing) return;
    if (!force && state.promptedVersion === version) return;
    const win = visibleWindow();
    if (!win && !force) {
      // NEXUS is in the tray: ask when its window is opened again.
      state.pendingPrompt = true;
      log.info(`update: ${version} ready; will ask when the NEXUS window is open`);
      return;
    }
    state.pendingPrompt = false;
    state.promptOpen = true;
    state.promptedVersion = version;
    let response = 1;
    try {
      const options = readyText(version);
      ({ response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)));
    } catch (error) {
      log.warn(`update: question not shown (${safeReason(error)})`);
      return;
    } finally {
      state.promptOpen = false;
    }
    if (response !== 0) {
      log.info(`update: ${version} - person chose Later; it installs when NEXUS is quit`);
      return;
    }
    log.info(`update: ${version} - person chose Restart now; restarting to install`);
    state.installing = true;
    try {
      // Silent install, then NEXUS opens again on the new version.
      updater.quitAndInstall(true, true);
    } catch (error) {
      state.installing = false;
      log.warn(`update: restart to install failed (${safeReason(error)})`);
      await info("NEXUS could not restart to update.", "Please quit NEXUS from the tray icon and open it again. The update installs when NEXUS closes.");
    }
  }

  function onError(error) {
    const wasManual = state.manual;
    state.checking = false;
    state.manual = false;
    log.warn(`update: check or download failed (${safeReason(error)}); NEXUS keeps working and tries again later`);
    if (wasManual) void info("NEXUS could not check for updates right now.", "Please check your internet connection and try again later.");
  }

  function attach() {
    updater.on("checking-for-update", () => log.info(`update: checking (this is ${currentVersion})`));
    updater.on("update-not-available", (meta) => {
      const wasManual = state.manual;
      state.checking = false;
      state.manual = false;
      log.info(`update: none (latest is ${meta && meta.version ? meta.version : currentVersion})`);
      if (wasManual) void info(`NEXUS is up to date (version ${currentVersion}).`);
    });
    updater.on("update-available", (meta) => {
      const wasManual = state.manual;
      state.manual = false;
      const version = meta && meta.version ? meta.version : "?";
      log.info(`update: ${version} found; downloading in the background`);
      if (wasManual) void info(`NEXUS ${version} is downloading.`, "NEXUS will tell you when it is ready. You can keep working.");
    });
    updater.on("update-downloaded", (meta) => {
      state.checking = false;
      state.manual = false;
      const version = meta && meta.version ? meta.version : "?";
      if (state.readyVersion !== version) log.info(`update: ${version} downloaded and its sha512 matched latest.yml`);
      state.readyVersion = version;
      void promptRestart();
    });
    updater.on("error", onError);
  }

  async function check({ manual = false } = {}) {
    if (!state.enabled) {
      if (manual) void info("Automatic updates are off in this copy of NEXUS.", disabledReason || "Contact your administrator for the latest verified release.");
      return;
    }
    if (state.readyVersion) {
      if (manual) await promptRestart({ force: true });
      return;
    }
    // A check or download that has said nothing for a whole interval is treated as finished.
    if (state.checking && now() - state.checkStartedAt < CHECK_INTERVAL_MS) {
      if (manual) void info("NEXUS is already checking for updates.", "NEXUS will tell you when an update is ready.");
      return;
    }
    state.checking = true;
    state.checkStartedAt = now();
    state.manual = manual;
    try {
      const result = await updater.checkForUpdates();
      // The background download reports failures through the "error" event. Its promise must not
      // be left unhandled: an unhandled rejection would close NEXUS.
      if (result && result.downloadPromise && typeof result.downloadPromise.catch === "function") {
        result.downloadPromise.catch(() => {});
      }
      // null means the updater is not active (for example not installed); nothing more will come.
      if (result == null) {
        state.checking = false;
        if (state.manual) {
          state.manual = false;
          void info("Automatic updates are off in this copy of NEXUS.", "Contact your administrator for the latest verified release.");
        }
      }
    } catch (error) {
      // The "error" event normally reports this too; only log it once.
      if (state.checking) onError(error);
    }
  }

  function start() {
    if (state.started) return;
    state.started = true;
    if (!updater) {
      log.info(`update: automatic updates off (${disabledReason || "not available"})`);
      return;
    }
    if (!isFeedSafe(feed)) {
      log.warn("update: automatic updates off (the update address is not HTTPS)");
      return;
    }
    try {
      updater.logger = makeUpdaterLogger(log);
      updater.autoDownload = true;
      updater.autoInstallOnAppQuit = true;
      updater.allowPrerelease = false;
      updater.allowDowngrade = false;
      updater.fullChangelog = false;
      if ("disableWebInstaller" in updater) updater.disableWebInstaller = true;
      updater.requestHeaders = { ...(updater.requestHeaders || {}), "x-user-staging-id": STAGING_ID_SENT };
      updater.setFeedURL({ ...feed });
      attach();
    } catch (error) {
      log.warn(`update: automatic updates off (${safeReason(error)})`);
      return;
    }
    state.enabled = true;
    log.info(`update: on (${feed.provider === "github" ? `github.com/${feed.owner}/${feed.repo}` : "local test feed"}); first check in ${Math.round(FIRST_CHECK_DELAY_MS / 1000)} s, then every ${CHECK_INTERVAL_MS / 3600000} h`);
    state.firstTimer = timers.setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
    state.intervalTimer = timers.setInterval(() => void check(), CHECK_INTERVAL_MS);
  }

  function stop() {
    if (state.firstTimer) timers.clearTimeout(state.firstTimer);
    if (state.intervalTimer) timers.clearInterval(state.intervalTimer);
    state.firstTimer = null;
    state.intervalTimer = null;
  }

  /** Called when the NEXUS window is shown: asks the question that waited while NEXUS was in the tray. */
  function onWindowShown() {
    if (state.pendingPrompt) void promptRestart();
  }

  return {
    start,
    stop,
    checkNow: () => check({ manual: true }),
    onWindowShown,
    get state() {
      return { ...state };
    },
  };
}

function trustedRelease(config, publisher) {
  if (!publisher?.trim() || config?.provider !== FEED.provider || config.owner !== FEED.owner ||
      config.repo !== FEED.repo || config.host) return false;
  const names = Array.isArray(config.publisherName) ? config.publisherName : [config.publisherName];
  return names.length === 1 && names[0] === publisher;
}

/**
 * Why updates are off for this copy, or null when they can run. Updates need the installed app:
 * a portable copy or a development run has nothing to update in place.
 */
function updateBlocker({ isPackaged, platform = process.platform, env = process.env, smoke = false, config }) {
  if (smoke) return "smoke test";
  if (!isPackaged) return "development run";
  if (platform !== "win32") return "automatic updates are only set up for Windows so far";
  if (env.PORTABLE_EXECUTABLE_DIR || env.PORTABLE_EXECUTABLE_FILE) return "this is the portable copy of NEXUS";
  if (!trustedRelease(config, TRUSTED_PUBLISHER)) return "A verified Windows update publisher is required. Contact your administrator.";
  return null;
}

module.exports = {
  FEED,
  TRUSTED_PUBLISHER,
  trustedRelease,
  FIRST_CHECK_DELAY_MS,
  CHECK_INTERVAL_MS,
  isFeedSafe,
  safeReason,
  readyText,
  createUpdateController,
  updateBlocker,
};
