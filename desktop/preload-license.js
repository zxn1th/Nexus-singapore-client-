"use strict";

// Preload for the license window only. Exposes a narrow licensing API; no Node access.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nexusLicense", {
  status: () => ipcRenderer.invoke("license:status"),
  activate: (key) => ipcRenderer.invoke("license:activate", String(key || "").slice(0, 64)),
  buy: () => ipcRenderer.invoke("license:buy"),
  manageBilling: () => ipcRenderer.invoke("license:portal"),
  deactivate: () => ipcRenderer.invoke("license:deactivate"),
  close: () => ipcRenderer.invoke("license:close"),
});
