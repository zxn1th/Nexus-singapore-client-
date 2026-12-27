"use strict";

const path = require("node:path");
const { intakeTarget, intakeRequest } = require("./hosted-cases");
const { BrowserWindow, Menu, shell, app, screen, dialog } = require("electron");

const UI_DIR = path.join(__dirname, "..", "ui");
const ICON = path.join(__dirname, "..", "build", "icon.png");

function isExternal(url, appOrigin) {
  try {
    return new URL(url).origin !== appOrigin;
  } catch {
    return true;
  }
}

function openExternalSafe(url) {
  if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
}

function createSplash() {
  const win = new BrowserWindow({
    width: 440,
    height: 280,
    frame: false,
    resizable: false,
    show: false,
    icon: ICON,
    backgroundColor: "#08090e",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(UI_DIR, "splash.html"));
  win.once("ready-to-show", () => win.show());
  return {
    win,
    setStatus(text) {
      if (win.isDestroyed()) return;
      win.webContents.executeJavaScript(`window.setStatus(${JSON.stringify(text)})`).catch(() => {});
    },
    close() {
      if (!win.isDestroyed()) win.close();
    },
  };
}

function createFirstRunWindow() {
  const win = new BrowserWindow({
    width: 560,
    height: 720,
    resizable: false,
    show: false,
    icon: ICON,
    title: "Set up NEXUS AI OS",
    backgroundColor: "#08090e",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(UI_DIR, "first-run.html"));
  win.once("ready-to-show", () => win.show());
  return win;
}

function createLicenseWindow() {
  const win = new BrowserWindow({
    width: 520,
    height: 760,
    resizable: false,
    show: false,
    icon: ICON,
    title: "NEXUS AI OS license",
    backgroundColor: "#08090e",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload-license.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(UI_DIR, "license.html"));
  win.once("ready-to-show", () => win.show());
  return win;
}

function buildMenu({ onOpenData, onOpenLogs, onLicense, onCheckUpdates, onHostedCases }) {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        ...(onHostedCases ? [{ label: "Open hosted cases in browser…", click: onHostedCases }, { type: "separator" }] : []),
        { label: "Open data folder", click: onOpenData },
        { label: "Open logs folder", click: onOpenLogs },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        ...(onLicense ? [{ label: "License && billing…", click: onLicense }, { type: "separator" }] : []),
        ...(onCheckUpdates ? [{ label: "Check for updates…", click: onCheckUpdates }, { type: "separator" }] : []),
        { label: "nexusaios.space", click: () => openExternalSafe("https://nexusaios.space") },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// The same-device applicant gets a fresh, in-memory browser session. Avoid
// handing a local grant to a shell command or to a window with staff cookies.
async function createIntakeWindow(url, appOrigin, { show = true } = {}) {
  if (!intakeTarget(url, appOrigin)) throw new Error("Invalid local upload page.");
  const win = new BrowserWindow({
    width: 720, height: 840, show: false, title: "Private upload",
    webPreferences: {
      partition: "nexus-intake-" + crypto.randomUUID(),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  const web = win.webContents;
  web.setWindowOpenHandler(() => ({ action: "deny" }));
  web.session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  web.session.webRequest.onBeforeRequest(({ url: target }, done) => {
    done({ cancel: !intakeRequest(target, appOrigin) });
  });
  for (const event of ["will-navigate", "will-redirect"]) {
    web.on(event, (e, target) => {
      if (!intakeTarget(target, appOrigin)) e.preventDefault();
    });
  }
  if (show) win.once("ready-to-show", () => win.show());
  try {
    await win.loadURL(url);
    return win;
  } catch {
    if (!win.isDestroyed()) win.destroy();
    throw new Error("The local upload page could not be opened.");
  }
}

function createMainWindow(url, appOrigin, { show = true } = {}) {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    show: false,
    icon: ICON,
    title: "NEXUS AI OS",
    backgroundColor: "#08090e",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (intakeTarget(target, appOrigin)) {
      void createIntakeWindow(target, appOrigin).catch(() => {
        dialog.showErrorBox("Private upload", "Could not open the local upload page. Reissue the link and try again.");
      });
      return { action: "deny" };
    }
    if (isExternal(target, appOrigin)) {
      openExternalSafe(target);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
  win.webContents.on("will-navigate", (event, target) => {
    if (isExternal(target, appOrigin)) {
      event.preventDefault();
      openExternalSafe(target);
    }
  });
  // OAuth connectors: the app's /api/connectors/oauth/authorize route answers with a redirect to
  // the provider's consent page. Google refuses to sign users in inside an embedded window, so the
  // redirect target opens in the system browser instead and this window stays on the current page.
  // The provider sends the user back to http://localhost:<port>/api/connectors/oauth/callback/...,
  // which the server completes from the encrypted state without needing this window's session.
  win.webContents.on("will-redirect", (event, target) => {
    if (isExternal(target, appOrigin)) {
      event.preventDefault();
      openExternalSafe(target);
    }
  });
  if (show) win.once("ready-to-show", () => win.show());
  win.loadURL(url);
  return win;
}

/**
 * The quick chat pop-up (Ctrl+Shift+Space): a small window at the bottom right of the screen,
 * on top of other apps, showing NEXUS's chat page. Closing it only hides it.
 */
function createChatWindow(url, appOrigin) {
  const area = screen.getPrimaryDisplay().workArea;
  const width = 440;
  const height = Math.min(680, area.height - 40);
  const win = new BrowserWindow({
    width,
    height,
    x: area.x + area.width - width - 20,
    y: area.y + area.height - height - 20,
    show: false,
    alwaysOnTop: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    icon: ICON,
    title: "Chat with NEXUS",
    backgroundColor: "#0b0d14",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isExternal(target, appOrigin)) {
      openExternalSafe(target);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
  win.webContents.on("will-navigate", (event, target) => {
    if (isExternal(target, appOrigin)) {
      event.preventDefault();
      openExternalSafe(target);
    }
  });
  win.on("close", (event) => {
    if (app.isQuitting) return;
    event.preventDefault();
    win.hide();
  });
  win.loadURL(url);
  return win;
}

module.exports = { createSplash, createFirstRunWindow, createLicenseWindow, createIntakeWindow, createMainWindow, createChatWindow, buildMenu, isExternal };
