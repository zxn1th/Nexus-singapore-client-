// Local checks with disposable profiles, a loopback child and synthetic shell APIs.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { EventEmitter, once } from "node:events";
import profiles from "../lib/smoke-profile.js";
import { LicenseManager } from "../lib/license.js";
import { request, startServer } from "../lib/server.js";

const require = createRequire(import.meta.url);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-lifecycle-"));
const smoke = profiles.createSmokeProfile();
const log = { info() {}, warn() {}, error() {} };
const windows = new Set();
class TestWindow extends EventEmitter {
  static getAllWindows() { return [...windows]; }
  constructor(options) {
    super();
    this.options = options;
    this.webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler: (handler) => { this.open = handler; },
      session: { setPermissionRequestHandler() {}, webRequest: { onBeforeRequest() {} } },
    });
    windows.add(this);
  }
  setMenuBarVisibility() {}
  loadFile() {}
  async loadURL(url) { this.url = url; }
  isDestroyed() { return !windows.has(this); }
  destroy() { windows.delete(this); }
}

let keychainAvailable = false;
const opened = [];
const electron = require.resolve("electron");
const original = require.cache[electron];
require.cache[electron] = {
  loaded: true,
  exports: {
    BrowserWindow: TestWindow,
    shell: { async openExternal(url) { opened.push(url); } },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 410, height: 750 } }) },
    safeStorage: {
      isAsyncEncryptionAvailable: async () => keychainAvailable,
      encryptStringAsync: async (value) => Buffer.from("fixture:" + value),
      decryptStringAsync: async (bytes) => ({ result: bytes.toString().slice("fixture:".length) }),
    },
  },
};

const listener = http.createServer((req, res) => {
  res.write("incomplete");
  if (req.url === "/drop") {
    setTimeout(() => res.destroy(), 25);
  } else {
    const timer = setInterval(() => res.write("."), 20);
    res.on("close", () => clearInterval(timer));
  }
});
let embedded;
try {
  assert.equal(profiles.isSmokeProfile(undefined), false);
  assert.equal(profiles.isSmokeProfile(root), false);
  assert.equal(profiles.isSmokeProfile(smoke), true);
  console.log("PASS  Smoke checks require a disposable profile");

  const secrets = require("../lib/secrets.js");
  const file = path.join(root, "secrets.enc");
  const fresh = await secrets.loadOrCreateSecrets(file);
  assert.equal(fresh.mode, "plain");
  keychainAvailable = true;
  const upgraded = await secrets.loadOrCreateSecrets(file);
  assert.equal(upgraded.mode, "safeStorage");
  assert.deepEqual(upgraded.secrets, fresh.secrets);
  const stored = fs.readFileSync(file);
  keychainAvailable = false;
  await assert.rejects(secrets.mergeConnectorSecrets(file, upgraded.secrets, { MICROSOFT_CLIENT_ID: "fixture" }), /keychain/);
  assert.deepEqual(fs.readFileSync(file), stored);
  await assert.rejects(secrets.loadOrCreateSecrets(file), /keychain/);
  keychainAvailable = true;
  assert.deepEqual((await secrets.loadOrCreateSecrets(file)).secrets, fresh.secrets);
  console.log("PASS  Fallback secret store upgrades and stays protected during a keychain outage");

  // Avoid reading a real machine identifier or contacting the licensing service.
  const license = Object.assign(Object.create(LicenseManager.prototype), {
    state: { licenseKey: "synthetic-key", licenseToken: "fixture" },
    file: path.join(root, "license.json"), deviceId: "fixture", deviceName: () => "test", log,
  });
  license.save();
  const before = fs.readFileSync(license.file);
  for (const response of [{ status: 503, body: {} }, { status: 200, body: { ok: false } }]) {
    license.post = async () => ({ ...response, online: true });
    assert.equal((await license.deactivate()).ok, false);
    assert.deepEqual(fs.readFileSync(license.file), before);
  }
  license.post = async () => ({ online: true, status: 200, body: { token: "invalid", url: "file:///invalid" } });
  assert.equal((await license.activate("fixture")).ok, false);
  assert.equal((await license.portalUrl()).ok, false);
  assert.deepEqual(fs.readFileSync(license.file), before);
  license.post = async () => ({ online: true, status: 200, body: { ok: true, url: "https://billing.example.test/" } });
  assert.ok((await license.portalUrl()).ok);
  assert.ok((await license.deactivate()).ok);
  assert.equal(JSON.parse(fs.readFileSync(license.file)).licenseKey, null);
  license.post = async () => ({ online: false, status: 0, body: {} });
  const trial = await license.evaluate();
  assert.equal(license.summary(trial).mode, "trial");
  assert.ok(license.summary(trial).provisional);
  console.log("PASS  Failed activation and seat release preserve state, billing URLs are checked and offline trials display correctly");

  const ui = require("../lib/windows.js");
  const origin = "http://localhost:3311";
  const main = ui.createMainWindow(origin + "/app", origin);
  const popup = new TestWindow({});
  main.webContents.emit("did-create-window", popup);
  const chat = ui.createChatWindow(origin + "/app/chat", origin);
  assert.ok(chat.options.x >= 0 && chat.options.width <= 410);
  for (const win of [main, chat, popup]) {
    const external = "https://example.test/";
    const event = { url: external, isMainFrame: true, preventDefault() { this.blocked = true; } };
    win.webContents.emit("will-redirect", event);
    assert.ok(event.blocked);
    assert.equal(opened.pop(), external);
    assert.equal(win.open({ url: origin + "/app" }).action, "allow");
    assert.equal(win.open({ url: origin + "/intake#fixture" }).action, "deny");
    const isolated = [...windows].at(-1);
    assert.match(isolated.options.webPreferences.partition, /^nexus-intake-/);
    assert.equal(isolated.open({ url: external }).action, "deny");
  }
  const billing = ui.createLicenseWindow();
  assert.equal(billing.open({ url: origin + "/app" }).action, "deny");
  ui.closeWorkspaceWindows(billing);
  assert.deepEqual([...windows], [billing]);
  console.log("PASS  Workspace, chat and child windows isolate applicant uploads and close on lock");

  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const occupied = listener.address().port;
  const base = "http://127.0.0.1:" + occupied;
  await assert.rejects(request(base + "/drop", { timeoutMs: 2000 }), /aborted|reset|socket hang up/i);
  await assert.rejects(request(base + "/trickle", { timeoutMs: 200 }), /timeout|aborted/i);
  console.log("PASS  Interrupted and stalled HTTP responses do not hang startup");

  fs.writeFileSync(path.join(root, "server.js"), `
    const http = require("node:http");
    const fs = require("node:fs");
    let attempts = 0;
    const server = http.createServer((req, res) => {
      if (req.url !== "/api/ready") return res.end(String(attempts));
      attempts++;
      if (attempts === 1) return res.end("<html>Loading</html>");
      if (attempts === 2) return res.end(JSON.stringify({status: "unavailable"}));
      res.end(JSON.stringify({status: "ready"}));
    });
    process.on("SIGTERM", () => server.close(() => {
      fs.writeFileSync("drained", "done");
      process.exitCode = 0;
    }));
    server.listen(Number(process.env.PORT), process.env.HOSTNAME);
  `);
  embedded = await startServer({
    runtimeDir: root, dbPath: path.join(root, "test.db"), secrets: {},
    preferredPort: occupied, startTimeoutMs: 16000, logFile: path.join(root, "server.log"), log,
  });
  assert.notEqual(embedded.port, occupied);
  assert.equal((await request("http://127.0.0.1:" + embedded.port + "/")).body, "3");
  await Promise.all([embedded.stop(), embedded.stop()]);
  assert.equal(embedded.isRunning(), false);
  if (process.platform !== "win32") assert.equal(fs.readFileSync(path.join(root, "drained"), "utf8"), "done");
  console.log("PASS  Embedded server handles occupied ports, checks actual readiness and drains on shutdown");
} finally {
  if (original) require.cache[electron] = original;
  else delete require.cache[electron];
  if (embedded) await embedded.stop();
  listener.closeAllConnections();
  listener.close();
  for (const dir of [root, smoke]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
