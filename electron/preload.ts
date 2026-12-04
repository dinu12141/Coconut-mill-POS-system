import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("ceylonDesktop", {
  isDesktop: true,
  getRuntimeInfo: () => ipcRenderer.invoke("pos:get-runtime-info"),
  loadOfflineStore: (): Promise<string | null> =>
    ipcRenderer.invoke("pos:load-offline-store"),
  saveOfflineStore: (
    rawJson: string
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("pos:save-offline-store", rawJson),
  printReceipt: (
    silent = false
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("pos:print-receipt", silent),
  getBackupStatus: () => ipcRenderer.invoke("pos:get-backup-status"),
  pickBackupFolder: () => ipcRenderer.invoke("pos:pick-backup-folder"),
  clearBackupFolder: () => ipcRenderer.invoke("pos:clear-backup-folder"),
  writeBackupSnapshot: (filename: string, rawJson: string) =>
    ipcRenderer.invoke("pos:write-backup-snapshot", filename, rawJson),
  readBackupFile: (filename: string) =>
    ipcRenderer.invoke("pos:read-backup-file", filename),
});
