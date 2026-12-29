"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("chamakDesktop", {
  getConfig: () => ipcRenderer.invoke("chamak:get-config"),
  saveConfig: (next) => ipcRenderer.invoke("chamak:save-config", next),
  openServer: (payload) => ipcRenderer.invoke("chamak:open-server", payload),
  showLauncher: () => ipcRenderer.invoke("chamak:show-launcher"),
  syncJobs: (jobs) => ipcRenderer.invoke("chamak:sync-jobs", jobs),
  showToast: (title) => ipcRenderer.invoke("chamak:show-toast", title),
});
