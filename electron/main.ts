import fs from "node:fs";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, session } from "electron";

const MAX_STORE_BYTES = 5 * 1024 * 1024; // 5 MB safety cap
const MAX_DAILY_LOCAL_BACKUPS = 30;

const PROD_CSP =
  "default-src 'self'; script-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.googleapis.com https://oauth2.googleapis.com https://accounts.google.com; frame-src 'self' https://accounts.google.com; object-src 'none'; base-uri 'self'; form-action 'self'";

process.on("uncaughtException", (err) => {
  console.error("[Electron:uncaughtException]", err?.message ?? err);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Electron:unhandledRejection]", reason);
});

function getStorePaths() {
  const dir = path.join(app.getPath("userData"), "pos-data");
  return {
    dir,
    primary: path.join(dir, "mill-state.json"),
    backup: path.join(dir, "mill-state.bak.json"),
    temp: path.join(dir, "mill-state.tmp.json"),
    backupsDir: path.join(dir, "backups"),
    backupConfig: path.join(dir, "backup-config.json"),
  };
}

function readBackupConfig(): { customBackupDir: string | null } {
  const { backupConfig } = getStorePaths();
  try {
    if (!fs.existsSync(backupConfig)) return { customBackupDir: null };
    const parsed = JSON.parse(fs.readFileSync(backupConfig, "utf8")) as {
      customBackupDir?: unknown;
    };
    if (
      typeof parsed.customBackupDir === "string" &&
      parsed.customBackupDir.trim().length > 0
    ) {
      return { customBackupDir: parsed.customBackupDir };
    }
  } catch {
    // Ignore corrupt config file
  }
  return { customBackupDir: null };
}

function writeBackupConfig(customBackupDir: string | null): void {
  const { dir, backupConfig } = getStorePaths();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    backupConfig,
    JSON.stringify({ customBackupDir }, null, 2),
    "utf8"
  );
}

function sanitizeBackupFilename(rawName: string): string | null {
  const clean = path.basename(String(rawName || "").trim());
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(clean)) return null;
  return clean;
}

function listLocalBackupFiles() {
  const { backupsDir } = getStorePaths();
  try {
    if (!fs.existsSync(backupsDir)) return [];
    return fs
      .readdirSync(backupsDir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => {
        const stat = fs.statSync(path.join(backupsDir, name));
        return {
          name,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString().slice(0, 19).replace("T", " "),
        };
      })
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(0, MAX_DAILY_LOCAL_BACKUPS);
  } catch {
    return [];
  }
}

function pruneOldLocalBackups(backupsDir: string): void {
  try {
    const files = fs
      .readdirSync(backupsDir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse();
    for (const stale of files.slice(MAX_DAILY_LOCAL_BACKUPS)) {
      fs.unlinkSync(path.join(backupsDir, stale));
    }
  } catch {
    // Best-effort pruning
  }
}

function readOfflineStoreFile(): string | null {
  const { primary, backup } = getStorePaths();
  for (const candidate of [primary, backup]) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const stat = fs.statSync(candidate);
      if (stat.size <= 0 || stat.size > MAX_STORE_BYTES) continue;
      const raw = fs.readFileSync(candidate, "utf8");
      JSON.parse(raw);
      return raw;
    } catch {
      // Try backup if primary was corrupt
    }
  }
  return null;
}

function writeOfflineStoreFile(rawJson: string): { ok: boolean; error?: string } {
  if (typeof rawJson !== "string" || rawJson.length === 0) {
    return { ok: false, error: "Invalid store payload." };
  }
  if (Buffer.byteLength(rawJson, "utf8") > MAX_STORE_BYTES) {
    return { ok: false, error: "Offline store payload exceeds 5 MB limit." };
  }
  try {
    JSON.parse(rawJson);
  } catch {
    return { ok: false, error: "Offline store payload is not valid JSON." };
  }

  const { dir, primary, backup, temp } = getStorePaths();
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(primary)) {
      fs.copyFileSync(primary, backup);
    }
    fs.writeFileSync(temp, rawJson, "utf8");
    fs.renameSync(temp, primary);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to save offline data.",
    };
  }
}

let mainWindow: BrowserWindow | null = null;

function loadRendererContent(win: BrowserWindow) {
  if (process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void win.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: "Ceylon Oil Mill — POS & Operations",
    backgroundColor: "#F4F5F0",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow = win;
  win.once("ready-to-show", () => {
    win.maximize();
    win.show();
  });

  // Crash recovery if renderer unexpectedly terminates or fails to load
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error("[Electron:render-process-gone]", details.reason);
    if (!win.isDestroyed()) {
      loadRendererContent(win);
    }
  });

  win.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    console.error("[Electron:did-fail-load]", errorCode, errorDescription);
  });

  // Prevent arbitrary navigation away from the POS shell or opening unapproved popups
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const isAllowed =
      (devUrl && targetUrl.startsWith(devUrl)) || targetUrl.startsWith("file://");
    if (!isAllowed) {
      event.preventDefault();
    }
  });

  if (!process.env.VITE_DEV_SERVER_URL) {
    Menu.setApplicationMenu(null);
  }
  loadRendererContent(win);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (!process.env.VITE_DEV_SERVER_URL) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            "Content-Security-Policy": [PROD_CSP],
            "X-Content-Type-Options": ["nosniff"],
            "X-Frame-Options": ["DENY"],
            "Referrer-Policy": ["strict-origin-when-cross-origin"],
          },
        });
      });
    }
    createMainWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("pos:get-runtime-info", () => ({
  platform: process.platform,
  desktop: true,
  appVersion: app.getVersion(),
  userDataPath: app.getPath("userData"),
}));

ipcMain.handle("pos:load-offline-store", () => readOfflineStoreFile());

ipcMain.handle("pos:save-offline-store", (_event, rawJson: string) =>
  writeOfflineStoreFile(rawJson)
);

ipcMain.handle("pos:get-backup-status", () => {
  const { backupsDir } = getStorePaths();
  fs.mkdirSync(backupsDir, { recursive: true });
  const { customBackupDir } = readBackupConfig();
  return {
    defaultBackupDir: backupsDir,
    customBackupDir,
    files: listLocalBackupFiles(),
  };
});

ipcMain.handle("pos:pick-backup-folder", async () => {
  try {
    const dialogOpts: Electron.OpenDialogOptions = {
      title: "Select Google Drive Sync Folder or Local Backup Folder",
      buttonLabel: "Use This Backup Folder",
      properties: ["openDirectory", "createDirectory"],
    };
    const res =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts);
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, folderPath: null };
    }
    const chosen = res.filePaths[0];
    writeBackupConfig(chosen);
    return { canceled: false, folderPath: chosen };
  } catch (err) {
    return {
      canceled: true,
      error: err instanceof Error ? err.message : "Could not open folder picker.",
    };
  }
});

ipcMain.handle("pos:clear-backup-folder", () => {
  writeBackupConfig(null);
  return { ok: true };
});

ipcMain.handle(
  "pos:write-backup-snapshot",
  (_event, filename: string, rawJson: string) => {
    const cleanName = sanitizeBackupFilename(filename);
    if (!cleanName) {
      return { ok: false, error: "Invalid backup filename." };
    }
    if (
      typeof rawJson !== "string" ||
      Buffer.byteLength(rawJson, "utf8") > MAX_STORE_BYTES
    ) {
      return { ok: false, error: "Backup payload invalid or exceeds 5 MB limit." };
    }
    try {
      JSON.parse(rawJson);
    } catch {
      return { ok: false, error: "Backup payload is not valid JSON." };
    }

    const { backupsDir } = getStorePaths();
    try {
      fs.mkdirSync(backupsDir, { recursive: true });
      const primaryPath = path.join(backupsDir, cleanName);
      fs.writeFileSync(primaryPath, rawJson, "utf8");
      pruneOldLocalBackups(backupsDir);

      const { customBackupDir } = readBackupConfig();
      let customFolderPath: string | null = null;
      let customFolderError: string | undefined;

      if (customBackupDir) {
        try {
          fs.mkdirSync(customBackupDir, { recursive: true });
          const targetPath = path.join(customBackupDir, cleanName);
          fs.writeFileSync(targetPath, rawJson, "utf8");
          customFolderPath = targetPath;
        } catch (err) {
          customFolderError =
            err instanceof Error
              ? err.message
              : "Google Drive / sync folder is currently unavailable.";
        }
      }

      return {
        ok: true,
        primaryPath,
        customFolderPath,
        customFolderError,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to write backup.",
      };
    }
  }
);

ipcMain.handle("pos:read-backup-file", (_event, filename: string) => {
  const cleanName = sanitizeBackupFilename(filename);
  if (!cleanName) {
    return { ok: false, error: "Invalid backup filename." };
  }
  const { backupsDir } = getStorePaths();
  try {
    const target = path.join(backupsDir, cleanName);
    if (!fs.existsSync(target)) {
      return { ok: false, error: "Backup file not found." };
    }
    const rawJson = fs.readFileSync(target, "utf8");
    return { ok: true, rawJson };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not read backup file.",
    };
  }
});

ipcMain.handle("pos:print-receipt", async (event, silent = false) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { ok: false, error: "Window unavailable" };
  return new Promise<{ ok: boolean; error?: string }>((resolve) => {
    win.webContents.print(
      {
        silent: Boolean(silent),
        printBackground: true,
      },
      (success, failureReason) => {
        resolve(
          success
            ? { ok: true }
            : { ok: false, error: failureReason || "Print cancelled" }
        );
      }
    );
  });
});
