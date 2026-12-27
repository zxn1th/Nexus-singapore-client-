"use strict";

// Preload for the first-run window only. The main application window has no preload and no Node access.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nexusDesktop", {
  getInfo: () => ipcRenderer.invoke("first-run:info"),
  createAccount: (payload) =>
    ipcRenderer.invoke("first-run:create-account", {
      username: String(payload.username || ""),
      displayName: String(payload.displayName || ""),
      email: String(payload.email || ""),
      password: String(payload.password || ""),
      usageConsent: payload.usageConsent === true,
    }),
});
