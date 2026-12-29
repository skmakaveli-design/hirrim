"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("chamakDesktop", {
  syncJobs: (jobs) => ipcRenderer.invoke("chamak:sync-jobs", jobs),
  showToast: (title) => ipcRenderer.invoke("chamak:show-toast", title),
  retryConnect: () => ipcRenderer.invoke("chamak:retry-connect"),
});
