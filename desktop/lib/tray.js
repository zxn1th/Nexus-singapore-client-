"use strict";

const path = require("node:path");
const { Tray, Menu, nativeImage, app } = require("electron");

const ICON = path.join(__dirname, "..", "build", "icon.png");
const HIDDEN_ARG = "--hidden";

/**
 * Keeps NEXUS running in the system tray when its window is closed, so scheduled
 * work (daily reels) still happens. Quit from the tray menu. "Start with Windows"
 * launches NEXUS hidden at sign-in.
 */
function createTray({ appName, onOpen, onQuit, log }) {
  let image = nativeImage.createFromPath(ICON);
  if (!image.isEmpty()) image = image.resize({ width: 16, height: 16 });
  const tray = new Tray(image);
  tray.setToolTip(`${appName} is running`);

  const supportsLogin = process.platform === "win32" || process.platform === "darwin";
  const startsAtLogin = () => supportsLogin && app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin;

  const rebuild = () => {
    const template = [
      { label: `Open ${appName}`, click: onOpen },
      { type: "separator" },
      ...(supportsLogin
        ? [
            {
              label: process.platform === "darwin" ? "Open at Login" : "Start with Windows",
              type: "checkbox",
              checked: startsAtLogin(),
              click: (item) => {
                app.setLoginItemSettings({ openAtLogin: item.checked, args: [HIDDEN_ARG] });
                log.info(`tray: start at login ${item.checked ? "on" : "off"}`);
                rebuild();
              },
            },
            { type: "separator" },
          ]
        : []),
      { label: `Quit ${appName}`, click: onQuit },
    ];
    tray.setContextMenu(Menu.buildFromTemplate(template));
  };
  rebuild();
  tray.on("click", onOpen);
  tray.on("double-click", onOpen);
  return tray;
}

/** True when NEXUS was started by "Start with Windows" (no window until the user opens it). */
function startedHidden() {
  return process.argv.includes(HIDDEN_ARG);
}

module.exports = { createTray, startedHidden };
