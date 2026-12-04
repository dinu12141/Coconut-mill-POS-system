import {
  getBackupEngineMeta,
  getTodayDateStr,
  saveBackupEngineMeta,
} from "@/lib/backupRecovery";
import type { MillState } from "@/types/system";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE_FOLDER_NAME = "Ceylon Oil Mill Backups";

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleAccountsWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          callback: (resp: GoogleTokenResponse) => void;
          error_callback?: (err: { message?: string; type?: string }) => void;
        }) => {
          requestAccessToken: (options?: { prompt?: string }) => void;
        };
      };
    };
  };
}

let sessionDriveToken: { accessToken: string; expiresAt: number } | null = null;
let gisScriptPromise: Promise<void> | null = null;

export function getGoogleDriveClientId(): string {
  const envId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  if (envId) return envId;
  return (getBackupEngineMeta().googleClientId ?? "").trim();
}

export function hasActiveGoogleDriveToken(): boolean {
  return Boolean(
    sessionDriveToken && Date.now() < sessionDriveToken.expiresAt - 30_000
  );
}

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser runtime unavailable."));
  }
  const win = window as unknown as GoogleAccountsWindow;
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Google Sign-In script.")),
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error("Could not reach Google Sign-In (check internet/CSP)."));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

export async function connectGoogleDriveOAuth(
  clientIdOverride?: string
): Promise<{ ok: boolean; error?: string }> {
  const clientId = (clientIdOverride ?? getGoogleDriveClientId()).trim();
  if (!clientId || !clientId.includes(".apps.googleusercontent.com")) {
    return {
      ok: false,
      error:
        "Enter a valid Google OAuth Web Client ID (ending in .apps.googleusercontent.com) first.",
    };
  }

  try {
    await loadGoogleIdentityScript();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to load Google Sign-In.",
    };
  }

  const win = window as unknown as GoogleAccountsWindow;
  const oauth2 = win.google?.accounts?.oauth2;
  if (!oauth2) {
    return { ok: false, error: "Google OAuth client unavailable in this environment." };
  }

  return new Promise((resolve) => {
    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            resolve({
              ok: false,
              error: resp.error_description || resp.error || "Google Drive sign-in cancelled.",
            });
            return;
          }
          const ttlMs = (resp.expires_in ?? 3500) * 1000;
          sessionDriveToken = {
            accessToken: resp.access_token,
            expiresAt: Date.now() + ttlMs,
          };
          saveBackupEngineMeta({ googleClientId: clientId, lastDriveError: undefined });
          resolve({ ok: true });
        },
        error_callback: (err) => {
          resolve({
            ok: false,
            error: err?.message || "Google Drive authorization popup closed.",
          });
        },
      });
      client.requestAccessToken({ prompt: hasActiveGoogleDriveToken() ? "" : "consent" });
    } catch (err) {
      resolve({
        ok: false,
        error: err instanceof Error ? err.message : "Google Drive OAuth failed.",
      });
    }
  });
}

async function ensureBackupFolderId(accessToken: string): Promise<string> {
  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!searchRes.ok) {
    throw new Error(`Google Drive query failed (HTTP ${searchRes.status}).`);
  }
  const found = (await searchRes.json()) as {
    files?: Array<{ id?: string }>;
  };
  if (found.files?.[0]?.id) {
    return found.files[0].id;
  }

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Could not create "${DRIVE_FOLDER_NAME}" folder in Drive.`);
  }
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new Error("Google Drive returned empty folder ID.");
  }
  return created.id;
}

async function findExistingFileInFolder(
  accessToken: string,
  folderId: string,
  filename: string
): Promise<string | null> {
  const q = encodeURIComponent(
    `name='${filename}' and '${folderId}' in parents and trashed=false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: Array<{ id?: string }> };
  return data.files?.[0]?.id ?? null;
}

/**
 * Uploads today's Ceylon Oil Mill JSON snapshot directly to Google Drive ("Ceylon Oil Mill Backups").
 */
export async function uploadDailyBackupToGoogleDrive(
  state: MillState,
  options?: { interactiveIfNeeded?: boolean; clientIdOverride?: string }
): Promise<{ ok: boolean; fileName?: string; error?: string }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, error: "Offline — Google Drive cloud upload waiting for internet." };
  }

  if (!hasActiveGoogleDriveToken()) {
    if (!options?.interactiveIfNeeded) {
      return { ok: false, error: "Google Drive session not connected." };
    }
    const auth = await connectGoogleDriveOAuth(options.clientIdOverride);
    if (!auth.ok) {
      saveBackupEngineMeta({ lastDriveError: auth.error });
      return { ok: false, error: auth.error };
    }
  }

  const token = sessionDriveToken?.accessToken;
  if (!token) {
    return { ok: false, error: "Google Drive access token unavailable." };
  }

  const today = getTodayDateStr();
  const fileName = `ceylon-oil-mill-backup-${today}.json`;

  try {
    const folderId = await ensureBackupFolderId(token);
    const existingFileId = await findExistingFileInFolder(token, folderId, fileName);

    const payloadJson = JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        state,
      },
      null,
      2
    );

    const boundary = `ceylon_oil_mill_${Date.now().toString(36)}`;
    const metadata = existingFileId
      ? { name: fileName }
      : { name: fileName, parents: [folderId] };

    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${payloadJson}\r\n` +
      `--${boundary}--`;

    const uploadUrl = existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart`
      : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";

    const uploadRes = await fetch(uploadUrl, {
      method: existingFileId ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });

    if (!uploadRes.ok) {
      if (uploadRes.status === 401) {
        sessionDriveToken = null;
      }
      const errMsg = `Google Drive upload failed (HTTP ${uploadRes.status}).`;
      saveBackupEngineMeta({ lastDriveError: errMsg });
      return { ok: false, error: errMsg };
    }

    const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
    saveBackupEngineMeta({
      lastDriveBackupDate: today,
      lastDriveBackupAt: stamp,
      lastDriveFileName: fileName,
      lastDriveError: undefined,
    });
    return { ok: true, fileName };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Google Drive upload failed.";
    saveBackupEngineMeta({ lastDriveError: msg });
    return { ok: false, error: msg };
  }
}
