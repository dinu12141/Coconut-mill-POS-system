/// <reference types="vite/client" />

export interface DesktopBackupFileMeta {
  name: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface DesktopBackupStatus {
  defaultBackupDir: string;
  customBackupDir: string | null;
  files: DesktopBackupFileMeta[];
}

export interface CeylonDesktopBridge {
  isDesktop: boolean;
  getRuntimeInfo: () => Promise<{
    platform: string;
    desktop: boolean;
    appVersion: string;
    userDataPath?: string;
  }>;
  loadOfflineStore: () => Promise<string | null>;
  saveOfflineStore: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  printReceipt: (silent?: boolean) => Promise<{ ok: boolean; error?: string }>;
  getBackupStatus: () => Promise<DesktopBackupStatus>;
  pickBackupFolder: () => Promise<{
    canceled: boolean;
    folderPath?: string | null;
    error?: string;
  }>;
  clearBackupFolder: () => Promise<{ ok: boolean }>;
  writeBackupSnapshot: (
    filename: string,
    rawJson: string
  ) => Promise<{
    ok: boolean;
    primaryPath?: string;
    customFolderPath?: string | null;
    customFolderError?: string;
    error?: string;
  }>;
  readBackupFile: (filename: string) => Promise<{
    ok: boolean;
    rawJson?: string;
    error?: string;
  }>;
}

declare global {
  interface Window {
    ceylonDesktop?: CeylonDesktopBridge;
  }
}
