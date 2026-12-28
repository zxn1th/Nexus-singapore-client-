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
  if (!/^(https?:|mailto:)/i.test(url)) return;
  void shell.openExternal(url).catch(() => {
    dialog.showErrorBox("NEXUS AI OS", "This link could not be opened. Check your default browser or mail app.");
  });
}

function restrictSetupWindow(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  for (const event of ["will-navigate", "will-redirect"]) {
    win.webContents.on(event, (e) => e.preventDefault());
  }
}

function closeWorkspaceWindows(keep) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win !== keep && !win.isDestroyed()) win.destroy();
  }
}

function createSplash() {
  const win = new BrowserWindow({
    width: 440,
    height: 280,
    frame: false,
    resizable: false,
    show: false,
    icon: ICON,
    backgroundColor: "#102940",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  let status = "Starting…";
  let loaded = false;
  const applyStatus = () => {
    if (loaded && !win.isDestroyed()) {
      win.webContents.executeJavaScript(`document.getElementById("status").textContent = ${JSON.stringify(status)}`).catch(() => {});
    }
  };
  win.webContents.once("did-finish-load", () => {
    loaded = true;
    applyStatus();
  });
  restrictSetupWindow(win);
  win.loadFile(path.join(UI_DIR, "splash.html"));
  win.once("ready-to-show", () => win.show());
  return {
    win,
    setStatus(text) {
      status = text;
      applyStatus();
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
    backgroundColor: "#102940",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  restrictSetupWindow(win);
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
    backgroundColor: "#102940",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload-license.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  restrictSetupWindow(win);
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
    web.on(event, (e) => {
      if (!intakeTarget(e.url, appOrigin)) e.preventDefault();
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

// The main workspace, quick chat and their local popups use the same browser policy.
// Consent pages open in the system browser. Applicant links require a separate
// session even when the link navigates the current tab.
function configureWorkspaceNavigation(win, appOrigin) {
  const handled = (target) => {
    if (intakeTarget(target, appOrigin)) {
      void createIntakeWindow(target, appOrigin).catch(() => {
        dialog.showErrorBox("Private upload", "Could not open the local upload page. Reissue the link and try again.");
      });
      return true;
    }
    if (!isExternal(target, appOrigin)) return false;
    openExternalSafe(target);
    return true;
  };
  win.webContents.setWindowOpenHandler(({ url }) => ({ action: handled(url) ? "deny" : "allow" }));
  win.webContents.on("did-create-window", (child) => configureWorkspaceNavigation(child, appOrigin));
  for (const event of ["will-navigate", "will-redirect"]) {
    win.webContents.on(event, (e) => {
      if (e.isMainFrame === false) return;
      if (handled(e.url)) e.preventDefault();
    });
  }
}

function loadWorkspace(win, url) {
  void win.loadURL(url).catch(async (error) => {
    // Closing a popup or starting a second navigation can interrupt the first load.
    if (win.isDestroyed() || app.isQuitting || error.code === "ERR_ABORTED") return;
    const { response } = await dialog.showMessageBox(win, {
      type: "warning",
      message: "NEXUS could not load this window.",
      detail: "Retry now or close the window and open it again later.",
      buttons: ["Retry", "Close"],
      cancelId: 1,
    });
    if (win.isDestroyed() || app.isQuitting) return;
    if (response === 0) loadWorkspace(win, url);
    else win.close();
  });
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
    backgroundColor: "#0d2031",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  configureWorkspaceNavigation(win, appOrigin);
  if (show) win.once("ready-to-show", () => win.show());
  loadWorkspace(win, url);
  return win;
}

/**
 * The quick chat pop-up (Ctrl+Shift+Space): a small window at the bottom right of the screen,
 * on top of other apps, showing NEXUS's chat page. Closing it only hides it.
 */
function createChatWindow(url, appOrigin) {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(440, area.width - 40);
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
    backgroundColor: "#0d2031",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  configureWorkspaceNavigation(win, appOrigin);
  win.on("close", (event) => {
    if (app.isQuitting) return;
    event.preventDefault();
    win.hide();
  });
  loadWorkspace(win, url);
  return win;
}

module.exports = { closeWorkspaceWindows, createSplash, createFirstRunWindow, createLicenseWindow, createIntakeWindow, createMainWindow, createChatWindow, buildMenu, isExternal };
