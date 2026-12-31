// Checks the automatic-update logic with a pretend updater (no network, no Electron):
// HTTPS-only feed, check on start and every few hours, background download, the
// "Restart now / Later" question, "Later" never restarts, failures stay silent, logs stay clean.
// Run: npm run test:auto-update
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import os from "node:os";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const u = require("../desktop/lib/updater.js");

let checks = 0;
const ok = (value, message) => {
  assert.ok(value, message);
  checks += 1;
};
const eq = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks += 1;
};
const tick = () => new Promise((resolve) => setImmediate(resolve));

let unhandled = 0;
process.on("unhandledRejection", () => {
  unhandled += 1;
});

/** A pretend electron-updater autoUpdater. checkResults: what each checkForUpdates call does. */
function fakeUpdater(checkResults = []) {
  const updater = new EventEmitter();
  updater.calls = { check: 0, quitAndInstall: [], setFeedURL: [] };
  updater.setFeedURL = (feed) => updater.calls.setFeedURL.push(feed);
  updater.quitAndInstall = (...args) => updater.calls.quitAndInstall.push(args);
  updater.disableWebInstaller = false;
  updater.checkForUpdates = async () => {
    const step = checkResults[updater.calls.check] || { none: true };
    updater.calls.check += 1;
    updater.emit("checking-for-update");
    if (step.fail) {
      updater.emit("error", step.fail);
      throw step.fail;
    }
    if (step.none) {
      updater.emit("update-not-available", { version: "0.1.34" });
      return { updateInfo: { version: "0.1.34" }, downloadPromise: null };
    }
    updater.emit("update-available", { version: step.version });
    const downloadPromise = step.downloadFails
      ? Promise.reject(Object.assign(new Error("sha512 checksum mismatch"), { code: "ERR_CHECKSUM_MISMATCH" }))
      : Promise.resolve(["installer.exe"]);
    if (step.downloadFails) setImmediate(() => updater.emit("error", new Error("sha512 checksum mismatch")));
    else setImmediate(() => updater.emit("update-downloaded", { version: step.version }));
    return { updateInfo: { version: step.version }, downloadPromise };
  };
  return updater;
}

function fakeDialog(responses = []) {
  const shown = [];
  return {
    shown,
    async showMessageBox(...args) {
      const options = args.length === 2 ? args[1] : args[0];
      shown.push({ options, hasParent: args.length === 2 });
      const response = responses.length ? responses.shift() : 0;
      return { response };
    },
  };
}

function fakeLog() {
  const lines = [];
  return { lines, info: (m) => lines.push(`INFO ${m}`), warn: (m) => lines.push(`WARN ${m}`), error: (m) => lines.push(`ERROR ${m}`) };
}

function fakeTimers() {
  const timers = { timeouts: [], intervals: [] };
  timers.setTimeout = (fn, ms) => {
    timers.timeouts.push({ fn, ms });
    return timers.timeouts.length;
  };
  timers.setInterval = (fn, ms) => {
    timers.intervals.push({ fn, ms });
    return 100 + timers.intervals.length;
  };
  timers.clearTimeout = () => {};
  timers.clearInterval = () => {};
  return timers;
}

const visibleWindow = { isDestroyed: () => false, isVisible: () => true };
const hiddenWindow = { isDestroyed: () => false, isVisible: () => false };

// 1. The feed: HTTPS only.
ok(u.isFeedSafe(u.FEED), "the release feed is accepted");
eq(u.FEED, { provider: "github", owner: "zxn1th", repo: "Nexus-singapore-client-" }, "feed is the public releases repo");
ok(u.isFeedSafe({ provider: "generic", url: "https://example.com/updates/" }), "https generic feed accepted");
ok(!u.isFeedSafe({ provider: "generic", url: "http://example.com/updates/" }), "plain http to the internet refused");
ok(u.isFeedSafe({ provider: "generic", url: "http://127.0.0.1:8765/" }), "loopback http (local test feed) accepted");
ok(!u.isFeedSafe({ provider: "github", owner: "a", repo: "b", host: "evil.example" }), "github feed with another host refused");
ok(!u.isFeedSafe({ provider: "s3", bucket: "x" }), "other providers refused");
ok(!u.isFeedSafe(null), "no feed refused");

// 2. Which copies update.
const signed = { ...u.FEED, publisherName: ["Sample Publisher"] };
for (const config of [undefined, u.FEED, signed]) {
  ok(u.updateBlocker({ isPackaged: true, platform: "win32", env: {}, config }), "no download without an approved publisher");
}
ok(u.trustedRelease(signed, "Sample Publisher"), "single matching pinned publisher");
for (const config of [null, u.FEED, { ...signed, owner: "other" }, { ...signed, host: "other.invalid" },
  { ...signed, publisherName: ["Sample Publisher", "other"] }, { ...signed, publisherName: "other" }]) {
  ok(!u.trustedRelease(config, "Sample Publisher"), "reject untrusted release configuration");
}
ok(/portable/.test(u.updateBlocker({ isPackaged: true, platform: "win32", env: { PORTABLE_EXECUTABLE_DIR: "D:\\" } })), "portable copy does not update");
ok(u.updateBlocker({ isPackaged: false, platform: "win32", env: {} }), "development run does not update");
ok(u.updateBlocker({ isPackaged: true, platform: "win32", env: {}, smoke: true }), "smoke test does not update");
ok(u.updateBlocker({ isPackaged: true, platform: "darwin", env: {} }), "Mac not set up yet");

// 3. Start: settings, feed, check on start and every few hours.
{
  const updater = fakeUpdater();
  const timers = fakeTimers();
  const log = fakeLog();
  const c = u.createUpdateController({ updater, dialog: fakeDialog(), log, getWindow: () => visibleWindow, currentVersion: "0.1.34", timers });
  c.start();
  eq(updater.calls.setFeedURL, [{ provider: "github", owner: "zxn1th", repo: "Nexus-singapore-client-" }], "feed set to the releases repo");
  ok(updater.autoDownload === true, "downloads in the background");
  ok(updater.autoInstallOnAppQuit === true, "after Later, installs when NEXUS is quit");
  ok(updater.allowPrerelease === false && updater.allowDowngrade === false, "no pre-releases, no downgrades");
  ok(updater.disableWebInstaller === true, "web installer off");
  eq(updater.requestHeaders, { "x-user-staging-id": "00000000-0000-0000-0000-000000000000" }, "no per-install id is sent to GitHub");
  eq(timers.timeouts.map((t) => t.ms), [u.FIRST_CHECK_DELAY_MS], "one check soon after start");
  ok(u.FIRST_CHECK_DELAY_MS <= 2 * 60 * 1000, "first check within 2 minutes of start");
  eq(timers.intervals.map((t) => t.ms), [u.CHECK_INTERVAL_MS], "then a repeating check");
  ok(u.CHECK_INTERVAL_MS >= 2 * 3600 * 1000 && u.CHECK_INTERVAL_MS <= 6 * 3600 * 1000, "every few hours (2 to 6)");
  c.start();
  eq(timers.intervals.length, 1, "starting twice does not double the timers");
}

// 4. Unsafe feed or no updater: updates stay off, NEXUS carries on.
{
  const updater = fakeUpdater();
  const log = fakeLog();
  const c = u.createUpdateController({ updater, dialog: fakeDialog(), log, feed: { provider: "generic", url: "http://updates.example.com/" }, timers: fakeTimers() });
  c.start();
  eq(updater.calls.setFeedURL.length, 0, "non-HTTPS feed never set");
  ok(log.lines.some((l) => /not HTTPS/.test(l)), "non-HTTPS feed logged");
  ok(!c.state.enabled, "updates off with a non-HTTPS feed");
}
{
  const dialog = fakeDialog();
  const log = fakeLog();
  const c = u.createUpdateController({ updater: null, disabledReason: "this is the portable copy of NEXUS", dialog, log, timers: fakeTimers() });
  c.start();
  ok(log.lines.some((l) => /automatic updates off \(this is the portable copy/.test(l)), "portable: logged as off");
  await c.checkNow();
  await tick();
  ok(dialog.shown.length === 1 && /off in this copy/.test(dialog.shown[0].options.message), "portable: Check for updates explains it is off");
}

// 5. Nothing new: silent on the timer, a clear answer when asked.
{
  const updater = fakeUpdater([{ none: true }, { none: true }]);
  const dialog = fakeDialog();
  const log = fakeLog();
  const timers = fakeTimers();
  const c = u.createUpdateController({ updater, dialog, log, getWindow: () => visibleWindow, currentVersion: "0.1.34", timers });
  c.start();
  timers.timeouts[0].fn();
  await tick();
  eq(updater.calls.check, 1, "timer runs a check");
  eq(dialog.shown.length, 0, "no message when nothing is new");
  await c.checkNow();
  await tick();
  ok(dialog.shown.length === 1 && dialog.shown[0].options.message === "NEXUS is up to date (version 0.1.34).", "manual check says up to date");
}

// 6. A failed check (offline, rate limit) stays silent and tries again later.
{
  const offline = Object.assign(new Error("net::ERR_INTERNET_DISCONNECTED"), { code: "ERR_INTERNET_DISCONNECTED" });
  const rateLimit = new Error("HttpError: 429 Too Many Requests\n at C:\\Users\\someone\\AppData\\Local\\x.js");
  const updater = fakeUpdater([{ fail: offline }, { fail: rateLimit }, { none: true }]);
  const dialog = fakeDialog();
  const log = fakeLog();
  const timers = fakeTimers();
  const c = u.createUpdateController({ updater, dialog, log, getWindow: () => visibleWindow, currentVersion: "0.1.34", timers });
  c.start();
  let threw = false;
  try {
    timers.timeouts[0].fn();
    await tick();
    timers.intervals[0].fn();
    await tick();
    timers.intervals[0].fn();
    await tick();
  } catch {
    threw = true;
  }
  ok(!threw, "a failed check never throws into NEXUS");
  eq(dialog.shown.length, 0, "a failed check shows nothing");
  eq(updater.calls.check, 3, "after a failure the next timer tries again");
  eq(log.lines.filter((l) => /^WARN update: check or download failed/.test(l)).length, 2, "each failure logged once");
  ok(log.lines.some((l) => /ERR_INTERNET_DISCONNECTED/.test(l)) && log.lines.some((l) => /429/.test(l)), "offline and rate-limit reasons in the log");
  ok(!log.lines.some((l) => /someone|AppData/.test(l)), "only the first line of an error is logged");
}

// 7. A broken download (sha512 mismatch) is rejected, logged, and never crashes NEXUS.
{
  const updater = fakeUpdater([{ version: "0.1.35", downloadFails: true }]);
  const dialog = fakeDialog();
  const log = fakeLog();
  const timers = fakeTimers();
  const c = u.createUpdateController({ updater, dialog, log, getWindow: () => visibleWindow, currentVersion: "0.1.34", timers });
  c.start();
  timers.timeouts[0].fn();
  await tick();
  await tick();
  await tick();
  eq(unhandled, 0, "a failed background download leaves no unhandled promise");
  eq(dialog.shown.length, 0, "a failed download shows nothing");
  eq(updater.calls.quitAndInstall.length, 0, "a failed download never installs");
  ok(log.lines.some((l) => /checksum mismatch/.test(l)), "checksum failure logged");
}

// 8. Downloaded: the question, "Later" never restarts, "Restart now" installs once.
{
  const updater = fakeUpdater([{ version: "0.1.35" }, { version: "0.1.35" }]);
  const dialog = fakeDialog([1, 0]);
  const log = fakeLog();
  const timers = fakeTimers();
  const c = u.createUpdateController({ updater, dialog, log, getWindow: () => visibleWindow, currentVersion: "0.1.34", timers });
  c.start();
  timers.timeouts[0].fn();
  await tick();
  await tick();
  await tick();
  eq(dialog.shown.length, 1, "one question when the update is ready");
  const q = dialog.shown[0];
  eq(q.options.message, "NEXUS 0.1.35 is ready. Restart to update.", "exact wording");
  eq(q.options.buttons, ["Restart now", "Later"], "Restart now / Later");
  eq([q.options.defaultId, q.options.cancelId], [0, 1], "closing the box counts as Later");
  ok(q.hasParent, "the question belongs to the NEXUS window");
  eq(updater.calls.quitAndInstall.length, 0, "Later: no restart");
  ok(log.lines.some((l) => /chose Later/.test(l)), "Later logged");
  // The 4-hourly check finds the same downloaded update: no nagging.
  updater.emit("update-downloaded", { version: "0.1.35" });
  await tick();
  eq(dialog.shown.length, 1, "Later: not asked again for the same version on the next check");
  eq(updater.calls.quitAndInstall.length, 0, "still no restart after the next check");
  // Help > Check for updates asks again; this time Restart now.
  await c.checkNow();
  await tick();
  eq(dialog.shown.length, 2, "Check for updates asks again");
  eq(updater.calls.quitAndInstall, [[true, true]], "Restart now: silent install, then NEXUS opens again");
  ok(log.lines.some((l) => /chose Restart now/.test(l)), "Restart now logged");
}

// 9. NEXUS hidden in the tray: wait for the window, never pop up and never restart by itself.
{
  let win = hiddenWindow;
  const updater = fakeUpdater([{ version: "0.1.35" }]);
  const dialog = fakeDialog([1]);
  const log = fakeLog();
  const timers = fakeTimers();
  const c = u.createUpdateController({ updater, dialog, log, getWindow: () => win, currentVersion: "0.1.34", timers });
  c.start();
  timers.timeouts[0].fn();
  await tick();
  await tick();
  await tick();
  eq(dialog.shown.length, 0, "no question while NEXUS is hidden");
  eq(updater.calls.quitAndInstall.length, 0, "no restart while hidden");
  win = visibleWindow;
  c.onWindowShown();
  await tick();
  eq(dialog.shown.length, 1, "asked when the window opens");
  eq(updater.calls.quitAndInstall.length, 0, "and Later still means no restart");
}

// 10. Manual check while a download runs, and a restart that fails.
{
  const updater = fakeUpdater([{ version: "0.1.35" }]);
  updater.quitAndInstall = () => {
    throw new Error("installer missing");
  };
  const dialog = fakeDialog([0]);
  const log = fakeLog();
  const timers = fakeTimers();
  const c = u.createUpdateController({ updater, dialog, log, getWindow: () => visibleWindow, currentVersion: "0.1.34", timers });
  c.start();
  await c.checkNow();
  ok(dialog.shown.some((d) => d.options.message === "NEXUS 0.1.35 is downloading."), "manual check says it is downloading");
  await tick();
  await tick();
  ok(dialog.shown.some((d) => /could not restart/.test(d.options.message)), "a failed restart is explained, not a crash");
}

// 11. Log lines carry no home folder, tokens or keys.
{
  const home = os.homedir();
  const r = u.safeReason(new Error(`ENOENT ${home}\\AppData\\Local\\nexus-ai-os-desktop-updater\\x.exe token=abc123secretvalue Authorization: Bearer abcdefghijklmnop ghp_ABCDEFGHIJKLMNOPQRST`));
  ok(!r.includes(home), "home folder removed");
  ok(!/abc123secretvalue|abcdefghijklmnop|ghp_ABCDEFGHIJ/.test(r), "token-like values hidden");
  const fwd = home.replace(/\\/g, "/");
  for (const variant of [home.toLowerCase(), home.toUpperCase(), fwd, `file:///${fwd}`]) {
    const v = u.safeReason(new Error(`ENOENT ${variant}/AppData/x.exe`));
    ok(!v.toLowerCase().includes(home.toLowerCase()) && !v.toLowerCase().includes(fwd.toLowerCase()), `home folder removed in any case or slash (${v})`);
  }
  for (const p of ["C:\\Users\\KARTHI~1.PAN\\AppData\\Local\\Temp\\x.exe", "D:/Users/someone/x", "c:\\users\\Some Name\\x"]) {
    ok(!/KARTHI~1|someone|Some\b/.test(u.safeReason(new Error(`spawn ${p} ENOENT`))), `user folder name removed (${p})`);
  }
  ok(u.safeReason(new Error("x".repeat(500))).length <= 201, "length capped");
  eq(u.safeReason(undefined), "unknown reason", "empty reason handled");
  const log = fakeLog();
  const updater = fakeUpdater();
  const c = u.createUpdateController({ updater, dialog: fakeDialog(), log, timers: fakeTimers() });
  c.start();
  updater.logger.info(`Downloading update to ${home}\\AppData\\Local\\nexus-ai-os-desktop-updater`);
  ok(!log.lines.some((l) => l.includes(home)), "electron-updater's own messages are filtered too");
}

eq(unhandled, 0, "no unhandled promise rejections anywhere");
console.log(`auto update: ${checks} checks passed`);
