import type { AppUpdater } from "electron-updater";
import { BrowserWindow, ipcMain } from "electron";

/** electron-updater takes ~100 ms to load, so it loads on the first check, not before the window. */
export function initUpdater(mainWindow: BrowserWindow) {
  let updater: Promise<AppUpdater> | null = null;
  const getUpdater = () => (updater ??= import("electron-updater").then(({ autoUpdater }) => configure(autoUpdater, mainWindow)));

  ipcMain.handle("update:check", async () => (await getUpdater()).checkForUpdates());
  ipcMain.on("update:install", () => void getUpdater().then((u) => u.quitAndInstall()));

  // Check for updates shortly after launch
  setTimeout(() => {
    getUpdater().then((u) => u.checkForUpdates()).catch(() => {
      // Silently fail if offline or no releases exist yet
    });
  }, 3000);
}

function configure(autoUpdater: AppUpdater, mainWindow: BrowserWindow): AppUpdater {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  function sendStatus(status: string, data?: unknown) {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send("update:status", { status, data });
  }

  autoUpdater.on("checking-for-update", () => {
    sendStatus("checking");
  });

  autoUpdater.on("update-available", (info) => {
    sendStatus("available", { version: info.version });
  });

  autoUpdater.on("update-not-available", () => {
    sendStatus("not-available");
  });

  autoUpdater.on("download-progress", (progress) => {
    sendStatus("progress", {
      percent: Math.round(progress.percent),
      bytesPerSecond: progress.bytesPerSecond,
      transferred: progress.transferred,
      total: progress.total,
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    sendStatus("downloaded", { version: info.version });
  });

  autoUpdater.on("error", (error) => {
    console.error("[updater] Update error:", error.message, error.stack);
    sendStatus("error", { message: error.message });
  });

  return autoUpdater;
}
