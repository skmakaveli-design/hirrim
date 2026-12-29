"use strict";

const {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  session,
  shell,
  Tray,
  Menu,
  Notification,
  nativeImage,
} = require("electron");
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const SUBTITLES = ["Kartal", "Kürşad Efe", "Aize", "Şerife Mina"];
const DEFAULT_SUBTITLE = "Kartal";

function configPath() {
  return path.join(app.getPath("userData"), "chamak-client.json");
}

function jobsPath() {
  return path.join(app.getPath("userData"), "hirrim-jobs.json");
}

function readConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath(), "utf8"));
    return {
      server: typeof parsed.server === "string" ? parsed.server : "http://127.0.0.1:3000",
      subtitle: SUBTITLES.includes(parsed.subtitle) ? parsed.subtitle : DEFAULT_SUBTITLE,
    };
  } catch {
    return { server: "http://127.0.0.1:3000", subtitle: DEFAULT_SUBTITLE };
  }
}

function writeConfig(next) {
  const current = readConfig();
  const merged = {
    server: typeof next.server === "string" && next.server.trim() ? next.server.trim() : current.server,
    subtitle: SUBTITLES.includes(next.subtitle) ? next.subtitle : current.subtitle,
  };
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(merged, null, 2));
  return merged;
}

function normalizeServer(value) {
  let next = String(value || "").trim();
  if (!next) next = "http://127.0.0.1:3000";
  if (!/^https?:\/\//i.test(next)) next = `http://${next}`;
  return next.replace(/\/+$/, "");
}

function trayIcon() {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAhklEQVR4nGP4z8Dwn4EIwDiqQJQjAowB0jAygBhAAyMDiAFkYDGABkYGAAOYQgxgBjGAGSAMYAYxgBkYGQAMsIUAZowMYAYxgBkYGQDsMIIYwAxjADKAGSAMYAYxgBkYGQDsMIIYwAxjADKAGsQMYgAzMTAAWZgMxgBjEAGYAAAAASUVORK5CYII=",
    "base64"
  );
  return nativeImage.createFromBuffer(png);
}

function jobTitleFromArgv(argv) {
  const list = Array.isArray(argv) ? argv : [];
  for (const item of list) {
    if (typeof item === "string" && item.startsWith("--hirrim-job-title=")) {
      return decodeURIComponent(item.slice("--hirrim-job-title=".length));
    }
  }
  return "";
}

function exePath() {
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

function windowsTaskName(id) {
  return `hirrim-job-${String(id || "").replace(/[^a-zA-Z0-9-]/g, "")}`;
}

function clearWindowsTask(id) {
  if (process.platform !== "win32") return;
  spawnSync("schtasks", ["/Delete", "/TN", windowsTaskName(id), "/F"], {
    windowsHide: true,
    stdio: "ignore",
  });
}

function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function scheduleWindowsTask(job) {
  if (process.platform !== "win32" || !job || !job.id) return;
  const due = new Date(job.at);
  if (Number.isNaN(due.getTime()) || due.getTime() <= Date.now()) return;
  const pad = (n) => String(n).padStart(2, "0");
  const title = encodeURIComponent(String(job.title || "İş zamanı").slice(0, 60));
  const iso = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}:00`;
  const script = [
    `$action = New-ScheduledTaskAction -Execute ${psQuote(exePath())} -Argument ${psQuote("--hirrim-job-title=" + title)}`,
    `$trigger = New-ScheduledTaskTrigger -Once -At ([datetime]::ParseExact('${iso}','yyyy-MM-ddTHH:mm:ss',[cultureinfo]::InvariantCulture))`,
    `Register-ScheduledTask -TaskName ${psQuote(windowsTaskName(job.id))} -Action $action -Trigger $trigger -Force | Out-Null`,
  ].join("; ");
  clearWindowsTask(job.id);
  spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, stdio: "ignore" }
  );
}

let mainWindow;
let tray;
let quitting = false;
const timers = new Map();
const shown = new Set();

function showToast(title) {
  const text = String(title || "İş zamanı");
  if (!Notification.isSupported()) return;
  const toast = new Notification({
    title: "hirrim",
    body: text,
  });
  toast.show();
}

function showWindow() {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
}

function clearJobTimers() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

function syncJobs(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  fs.mkdirSync(path.dirname(jobsPath()), { recursive: true });
  fs.writeFileSync(jobsPath(), JSON.stringify(list, null, 2));
  clearJobTimers();
  for (const job of list) {
    if (!job || job.fired || !job.id) continue;
    const due = Date.parse(job.at);
    if (!Number.isFinite(due)) continue;
    const wait = Math.max(due - Date.now(), 0);
    const timer = setTimeout(() => {
      if (shown.has(job.id)) return;
      shown.add(job.id);
      showToast(job.title);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("chamak:job-alert", job);
      }
    }, wait);
    timers.set(job.id, timer);
    scheduleWindowsTask(job);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: "#0f1115",
    title: "hirrim",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "launcher.html"));
  mainWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    mainWindow.setTitle("hirrim");
  });
  mainWindow.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("hirrim");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "hirrim'i aç", click: showWindow },
      {
        label: "Çıkış",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("click", showWindow);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const title = jobTitleFromArgv(argv);
    if (title) showToast(title);
    showWindow();
  });

  app.whenReady().then(() => {
    if (process.platform === "win32") {
      app.setAppUserModelId("app.hirrim.desktop");
    }
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(
        permission === "media" ||
          permission === "mediaKeySystem" ||
          permission === "notifications"
      );
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
      return (
        permission === "media" ||
        permission === "mediaKeySystem" ||
        permission === "notifications"
      );
    });
    ipcMain.handle("chamak:get-config", () => readConfig());
    ipcMain.handle("chamak:save-config", (_event, next) => writeConfig(next || {}));
    ipcMain.handle("chamak:sync-jobs", (_event, jobs) => {
      syncJobs(jobs);
      return { ok: true };
    });
    ipcMain.handle("chamak:show-toast", (_event, title) => {
      showToast(title);
      return { ok: true };
    });
    ipcMain.handle("chamak:open-server", async (_event, payload) => {
      const config = writeConfig({
        server: normalizeServer(payload?.server),
        subtitle: payload?.subtitle,
      });
      const target = new URL(config.server);
      target.searchParams.set("subtitle", config.subtitle);
      target.searchParams.set("server", config.server);
      try {
        await mainWindow.loadURL(target.toString());
      } catch (error) {
        await mainWindow.loadFile(path.join(__dirname, "launcher.html"));
        throw error;
      }
      mainWindow.setTitle("hirrim");
      return config;
    });
    ipcMain.handle("chamak:show-launcher", async () => {
      await mainWindow.loadFile(path.join(__dirname, "launcher.html"));
      mainWindow.setTitle("hirrim");
    });

    createWindow();
    createTray();
    const launchTitle = jobTitleFromArgv(process.argv);
    if (launchTitle) showToast(launchTitle);
    try {
      const saved = JSON.parse(fs.readFileSync(jobsPath(), "utf8"));
      syncJobs(saved);
    } catch {
      // no saved jobs yet
    }
    globalShortcut.register("CommandOrControl+Shift+L", () => {
      if (!mainWindow) return;
      mainWindow.loadFile(path.join(__dirname, "launcher.html"));
    });
  });
}

app.on("before-quit", () => {
  quitting = true;
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  clearJobTimers();
});

app.on("window-all-closed", () => {
  // Keep running in the tray so scheduled toasts can still appear.
});

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
});
