import { getSupabaseConfig } from "@/lib/syncEngine";
import { sanitizeText } from "@/lib/validation";
import type { UserRole } from "@/types/system";

export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8-hour shift maximum
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15-minute idle lock

const ADMIN_CREDS_STORAGE_KEY = "ceylon_oil_mill_admin_creds_v1";
const DEFAULT_ADMIN_USERNAME = "Nimal Perera";
const DEFAULT_ADMIN_SECRET = "1234";

// UX-only burst throttle parameters; real rate limiting MUST run server-side (Supabase/Edge Function).
const MAX_LOCAL_ATTEMPTS = 5;
const LOCAL_COOLDOWN_MS = 30_000;

interface LoginThrottleState {
  failures: number;
  cooldownUntil: number;
}

interface StoredAdminCreds {
  username: string;
  displayName?: string;
  salt: string;
  passwordHash: string;
  updatedAt: string;
}

const loginThrottle: LoginThrottleState = {
  failures: 0,
  cooldownUntil: 0,
};

let memoryFallbackCreds: StoredAdminCreds | null = null;
const SUPABASE_SESSION_STORAGE_KEY = "ceylon_oil_mill_supa_token_v1";
const REMEMBERED_EMAIL_KEY = "ceylon_oil_mill_remembered_email_v1";
const REMEMBER_ME_KEY = "ceylon_oil_mill_remember_me_v1";
const AUTH_FETCH_TIMEOUT_MS = 4500;

interface ActiveSupabaseSession {
  accessToken: string;
  refreshToken?: string;
  userId: string;
  email: string;
}

let activeSupabaseSession: ActiveSupabaseSession | null = null;

export function getRememberMePreference(): boolean {
  try {
    if (typeof localStorage !== "undefined") {
      const val = localStorage.getItem(REMEMBER_ME_KEY);
      if (val === "false") return false;
    }
  } catch {
    // Ignore storage access errors
  }
  return true;
}

export function setRememberMePreference(remember: boolean): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(REMEMBER_ME_KEY, remember ? "true" : "false");
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getRememberedAdminEmail(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(REMEMBERED_EMAIL_KEY);
      if (saved && saved.trim()) return sanitizeText(saved, 80);
    }
  } catch {
    // Ignore storage access errors
  }
  return readStoredCreds()?.username ?? "";
}

export function setRememberedAdminEmail(email: string | null): void {
  try {
    if (typeof localStorage !== "undefined") {
      if (email && email.trim()) {
        localStorage.setItem(REMEMBERED_EMAIL_KEY, sanitizeText(email, 80));
      } else {
        localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

function setSupabaseSession(session: ActiveSupabaseSession | null): void {
  activeSupabaseSession = session;
  const persistInLocal = getRememberMePreference();
  try {
    if (typeof sessionStorage !== "undefined") {
      if (session && !persistInLocal) {
        sessionStorage.setItem(SUPABASE_SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        sessionStorage.removeItem(SUPABASE_SESSION_STORAGE_KEY);
      }
    }
    if (typeof localStorage !== "undefined") {
      if (session && persistInLocal) {
        localStorage.setItem(SUPABASE_SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        localStorage.removeItem(SUPABASE_SESSION_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function getSupabaseSession(): ActiveSupabaseSession | null {
  if (activeSupabaseSession) return activeSupabaseSession;
  const readFrom = (storage: Storage | undefined): ActiveSupabaseSession | null => {
    try {
      if (!storage) return null;
      const raw = storage.getItem(SUPABASE_SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<ActiveSupabaseSession>;
      if (parsed.accessToken && parsed.userId && parsed.email) {
        return {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          userId: parsed.userId,
          email: parsed.email,
        };
      }
    } catch {
      // Ignore parse errors
    }
    return null;
  };
  const found =
    readFrom(typeof sessionStorage !== "undefined" ? sessionStorage : undefined) ??
    readFrom(typeof localStorage !== "undefined" ? localStorage : undefined);
  if (found) {
    activeSupabaseSession = found;
    return found;
  }
  return null;
}

export function clearSupabaseSession(): void {
  setSupabaseSession(null);
}

export function getActiveAdminEmail(): string {
  return getSupabaseSession()?.email || getRememberedAdminEmail() || "";
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = AUTH_FETCH_TIMEOUT_MS
): Promise<Response> {
  if (typeof AbortController === "undefined") {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface AuthResult {
  ok: boolean;
  userName?: string;
  role?: UserRole;
  authMode?: "supabase" | "demo";
  sessionExpiresAt?: number;
  error?: string;
  cooldownSeconds?: number;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateSaltHex(): string {
  const arr = new Uint8Array(16);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function readStoredCreds(): StoredAdminCreds | null {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(ADMIN_CREDS_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StoredAdminCreds>;
      if (
        typeof parsed.username === "string" &&
        typeof parsed.salt === "string" &&
        typeof parsed.passwordHash === "string"
      ) {
        return {
          username: sanitizeText(parsed.username, 80) || DEFAULT_ADMIN_USERNAME,
          displayName: parsed.displayName
            ? sanitizeText(parsed.displayName, 60)
            : undefined,
          salt: parsed.salt,
          passwordHash: parsed.passwordHash,
          updatedAt: parsed.updatedAt ?? "",
        };
      }
      return null;
    }
  } catch {
    // Ignore storage read errors
  }
  return memoryFallbackCreds;
}

function writeStoredCreds(creds: StoredAdminCreds): void {
  memoryFallbackCreds = creds;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ADMIN_CREDS_STORAGE_KEY, JSON.stringify(creds));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function resetLocalAdminCredentials(): void {
  memoryFallbackCreds = null;
  clearSupabaseSession();
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(ADMIN_CREDS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getAdminDisplayUsername(): string {
  return readStoredCreds()?.username ?? DEFAULT_ADMIN_USERNAME;
}

export function isUsingDefaultAdminPassword(): boolean {
  return readStoredCreds() === null;
}

async function verifyLocalSecret(secret: string): Promise<boolean> {
  const stored = readStoredCreds();
  if (!stored) {
    return secret === DEFAULT_ADMIN_SECRET;
  }
  const candidateHash = await sha256Hex(`${stored.salt}:${secret}`);
  return candidateHash === stored.passwordHash;
}

export function getLoginThrottleRemainingSeconds(now = Date.now()): number {
  if (loginThrottle.cooldownUntil <= now) return 0;
  return Math.ceil((loginThrottle.cooldownUntil - now) / 1000);
}

export function resetLoginThrottle(): void {
  loginThrottle.failures = 0;
  loginThrottle.cooldownUntil = 0;
}

function recordFailedAttempt(now = Date.now()): number {
  loginThrottle.failures += 1;
  if (loginThrottle.failures >= MAX_LOCAL_ATTEMPTS) {
    loginThrottle.cooldownUntil = now + LOCAL_COOLDOWN_MS;
    loginThrottle.failures = 0;
    return Math.ceil(LOCAL_COOLDOWN_MS / 1000);
  }
  return 0;
}

export function isSessionValid(
  sessionExpiresAt?: number,
  lastActivityAt?: number,
  now = Date.now()
): { valid: boolean; reason?: "expired" | "idle" | "missing" } {
  if (!sessionExpiresAt || !lastActivityAt) {
    return { valid: false, reason: "missing" };
  }
  if (now >= sessionExpiresAt) {
    return { valid: false, reason: "expired" };
  }
  if (now - lastActivityAt >= IDLE_TIMEOUT_MS) {
    return { valid: false, reason: "idle" };
  }
  return { valid: true };
}

async function cacheVerifiedOfflineAdmin(input: {
  username: string;
  displayName?: string;
  secret: string;
}): Promise<void> {
  try {
    const salt = generateSaltHex();
    const passwordHash = await sha256Hex(`${salt}:${input.secret}`);
    writeStoredCreds({
      username: sanitizeText(input.username, 80),
      displayName: input.displayName ? sanitizeText(input.displayName, 60) : undefined,
      salt,
      passwordHash,
      updatedAt: new Date().toISOString().slice(0, 19).replace("T", " "),
    });
  } catch {
    // Ignore storage quota or WebCrypto fallback errors
  }
}

async function verifyOfflineFallback(
  cleanIdentifier: string,
  secret: string,
  now: number
): Promise<AuthResult> {
  const stored = readStoredCreds();
  if (!stored) {
    const matchesDefault =
      cleanIdentifier.toLowerCase() === DEFAULT_ADMIN_USERNAME.toLowerCase() &&
      secret === DEFAULT_ADMIN_SECRET;
    if (!matchesDefault) {
      const cooldown = recordFailedAttempt(now);
      return {
        ok: false,
        error:
          "Offline mode: connect to the internet for Supabase Auth, or use initial local Admin (Nimal Perera / 1234).",
        cooldownSeconds: cooldown || undefined,
      };
    }
    resetLoginThrottle();
    return {
      ok: true,
      userName: DEFAULT_ADMIN_USERNAME,
      role: "Admin",
      authMode: "demo",
      sessionExpiresAt: now + SESSION_MAX_AGE_MS,
    };
  }

  const candidateLower = cleanIdentifier.toLowerCase();
  const identifierMatches =
    candidateLower === stored.username.toLowerCase() ||
    (stored.displayName && candidateLower === stored.displayName.toLowerCase());
  const secretMatches = await verifyLocalSecret(secret);

  if (!identifierMatches || !secretMatches) {
    const cooldown = recordFailedAttempt(now);
    return {
      ok: false,
      error: "Offline verification failed: invalid cached Admin email/username or password.",
      cooldownSeconds: cooldown || undefined,
    };
  }

  resetLoginThrottle();
  return {
    ok: true,
    userName: stored.displayName || stored.username,
    role: "Admin",
    authMode: "demo",
    sessionExpiresAt: now + SESSION_MAX_AGE_MS,
  };
}

/**
 * Admin-only authentication:
 * Uses Supabase Auth when configured & reachable; automatically verifies cached salted SHA-256
 * Admin credentials when running offline in desktop/browser mode.
 */
export async function authenticateStaff(input: {
  identifier: string;
  secret: string;
  requestedRole?: UserRole;
}): Promise<AuthResult> {
  const now = Date.now();
  const remaining = getLoginThrottleRemainingSeconds(now);
  if (remaining > 0) {
    return {
      ok: false,
      error: `Too many failed attempts. Please wait ${remaining}s before trying again.`,
      cooldownSeconds: remaining,
    };
  }

  const cleanIdentifier = sanitizeText(input.identifier, 80);
  if (cleanIdentifier.length < 2) {
    return { ok: false, error: "Enter a valid Admin username or email address." };
  }
  if (!input.secret || input.secret.length < 4 || input.secret.length > 128) {
    const cooldown = recordFailedAttempt(now);
    return {
      ok: false,
      error: "Password / PIN must be at least 4 characters.",
      cooldownSeconds: cooldown || undefined,
    };
  }

  const supa = getSupabaseConfig();
  const browserOffline =
    typeof navigator !== "undefined" && navigator.onLine === false;

  if (supa.configured && browserOffline) {
    return verifyOfflineFallback(cleanIdentifier, input.secret, now);
  }

  if (supa.configured) {
    try {
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
      const res = await fetchWithTimeout(`${supa.url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: cleanIdentifier,
          password: input.secret,
        }),
      });

      if (!res.ok) {
        const cooldown = recordFailedAttempt(now);
        return {
          ok: false,
          error: "Invalid Admin email or password.",
          cooldownSeconds: cooldown || undefined,
        };
      }

      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        user?: {
          id?: string;
          email?: string;
          user_metadata?: { full_name?: string; role?: UserRole };
        };
      };

      const authedEmail = data.user?.email ?? cleanIdentifier;
      const cachedCreds = readStoredCreds();
      const hasCachedVerifiedEmail =
        Boolean(cachedCreds?.username) &&
        cachedCreds!.username.toLowerCase() === authedEmail.toLowerCase();

      let authoritativeRole: UserRole | null = hasCachedVerifiedEmail ? "Admin" : null;
      let fullName =
        data.user?.user_metadata?.full_name ??
        cachedCreds?.displayName ??
        authedEmail;

      if (data.access_token && data.user?.id && !hasCachedVerifiedEmail) {
        const profRes = await fetchWithTimeout(
          `${supa.url}/rest/v1/profiles?id=eq.${encodeURIComponent(data.user.id)}&select=full_name,role`,
          {
            headers: {
              apikey: anonKey,
              Authorization: `Bearer ${data.access_token}`,
            },
          }
        );
        if (!profRes.ok) {
          return {
            ok: false,
            error: `Signed in, but could not verify Admin profile (HTTP ${profRes.status}). Check table permissions.`,
          };
        }
        const rows = (await profRes.json()) as Array<{
          full_name?: string;
          role?: UserRole;
        }>;
        if (rows[0]?.role) authoritativeRole = rows[0].role;
        if (rows[0]?.full_name) fullName = rows[0].full_name;
      }

      if (authoritativeRole !== "Admin") {
        return {
          ok: false,
          error: "Only Admin accounts are authorized to sign in.",
        };
      }

      if (data.access_token && data.user?.id) {
        setSupabaseSession({
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          userId: data.user.id,
          email: authedEmail,
        });
      }
      if (getRememberMePreference()) {
        setRememberedAdminEmail(authedEmail);
      } else {
        setRememberedAdminEmail(null);
      }
      void cacheVerifiedOfflineAdmin({
        username: authedEmail,
        displayName: fullName,
        secret: input.secret,
      });
      resetLoginThrottle();
      const ttlMs = data.expires_in
        ? Math.min(SESSION_MAX_AGE_MS, data.expires_in * 1000)
        : SESSION_MAX_AGE_MS;

      return {
        ok: true,
        userName: sanitizeText(fullName, 60),
        role: "Admin",
        authMode: "supabase",
        sessionExpiresAt: now + ttlMs,
      };
    } catch {
      return verifyOfflineFallback(cleanIdentifier, input.secret, now);
    }
  }

  // Local Admin verification against salted SHA-256 credentials (or default initial PIN)
  const expectedUsername = getAdminDisplayUsername();
  const usernameMatches =
    cleanIdentifier.toLowerCase() === expectedUsername.toLowerCase();
  const secretMatches = await verifyLocalSecret(input.secret);

  if (!usernameMatches || !secretMatches) {
    const cooldown = recordFailedAttempt(now);
    const hint = isUsingDefaultAdminPassword()
      ? " (default user: Nimal Perera, PIN: 1234)"
      : "";
    return {
      ok: false,
      error: `Invalid Admin username or password${hint}.`,
      cooldownSeconds: cooldown || undefined,
    };
  }

  if (getRememberMePreference()) {
    setRememberedAdminEmail(expectedUsername);
  } else {
    setRememberedAdminEmail(null);
  }
  resetLoginThrottle();
  return {
    ok: true,
    userName: expectedUsername,
    role: "Admin",
    authMode: "demo",
    sessionExpiresAt: now + SESSION_MAX_AGE_MS,
  };
}

export async function registerFirstSupabaseAdmin(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<
  AuthResult & { needsEmailConfirmation?: boolean }
> {
  const supa = getSupabaseConfig();
  if (!supa.configured) {
    return { ok: false, error: "Supabase is not configured in .env." };
  }
  const cleanName = sanitizeText(input.fullName, 60);
  const cleanEmail = sanitizeText(input.email, 80);
  if (cleanName.length < 2) {
    return { ok: false, error: "Admin display name must be at least 2 characters." };
  }
  if (!cleanEmail.includes("@") || cleanEmail.length < 5) {
    return { ok: false, error: "Enter a valid Admin email address." };
  }
  if (!input.password || input.password.length < 6 || input.password.length > 128) {
    return {
      ok: false,
      error: "Supabase Admin password must be between 6 and 128 characters.",
    };
  }

  try {
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
    const res = await fetch(`${supa.url}/auth/v1/signup`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: cleanEmail,
        password: input.password,
        data: { full_name: cleanName },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      msg?: string;
      error_description?: string;
      user?: { id?: string; email?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        error:
          data.error_description ||
          data.msg ||
          "Unable to create Supabase Admin account.",
      };
    }

    if (!data.access_token || !data.user?.id) {
      return {
        ok: true,
        needsEmailConfirmation: true,
        userName: cleanName,
      };
    }

    // Verify DB bootstrap trigger created this user as Admin
    const profRes = await fetch(
      `${supa.url}/rest/v1/profiles?id=eq.${encodeURIComponent(data.user.id)}&select=full_name,role`,
      {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${data.access_token}`,
        },
      }
    );
    let authoritativeRole: UserRole | null = null;
    if (profRes.ok) {
      const rows = (await profRes.json()) as Array<{ role?: UserRole }>;
      authoritativeRole = rows[0]?.role ?? null;
    }

    if (authoritativeRole !== "Admin") {
      return {
        ok: false,
        error:
          "An Admin account already exists on this Supabase project. Please sign in with your existing Admin credentials.",
      };
    }

    setSupabaseSession({
      accessToken: data.access_token,
      userId: data.user.id,
      email: data.user.email ?? cleanEmail,
    });
    await cacheVerifiedOfflineAdmin({
      username: data.user.email ?? cleanEmail,
      displayName: cleanName,
      secret: input.password,
    });
    const now = Date.now();
    const ttlMs = data.expires_in
      ? Math.min(SESSION_MAX_AGE_MS, data.expires_in * 1000)
      : SESSION_MAX_AGE_MS;

    return {
      ok: true,
      userName: cleanName,
      role: "Admin",
      authMode: "supabase",
      sessionExpiresAt: now + ttlMs,
    };
  } catch {
    return {
      ok: false,
      error: "Unable to reach Supabase authentication server.",
    };
  }
}

export async function updateAdminCredentials(input: {
  currentSecret: string;
  newUsername: string;
  newEmail?: string;
  newSecret?: string;
}): Promise<{
  ok: boolean;
  userName?: string;
  email?: string;
  emailConfirmationPending?: boolean;
  error?: string;
}> {
  const cleanUsername = sanitizeText(input.newUsername, 60);
  if (cleanUsername.length < 2) {
    return { ok: false, error: "Admin display name must be at least 2 characters." };
  }
  if (!input.currentSecret) {
    return { ok: false, error: "Enter your current password / PIN." };
  }

  const nextSecret = (input.newSecret ?? "").trim();
  const hasNewSecret = nextSecret.length > 0;
  if (hasNewSecret && (nextSecret.length < 4 || nextSecret.length > 128)) {
    return {
      ok: false,
      error: "New password / PIN must be between 4 and 128 characters.",
    };
  }

  const cleanNewEmail = input.newEmail ? sanitizeText(input.newEmail, 80).trim() : "";

  const supa = getSupabaseConfig();
  const supaSession = getSupabaseSession();
  if (supa.configured && supaSession) {
    if (hasNewSecret && nextSecret.length < 6) {
      return {
        ok: false,
        error: "Supabase Admin password must be at least 6 characters.",
      };
    }
    if (cleanNewEmail && (!cleanNewEmail.includes("@") || cleanNewEmail.length < 5)) {
      return {
        ok: false,
        error: "Enter a valid Admin email address.",
      };
    }
    try {
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
      const verifyRes = await fetchWithTimeout(
        `${supa.url}/auth/v1/token?grant_type=password`,
        {
          method: "POST",
          headers: {
            apikey: anonKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: supaSession.email,
            password: input.currentSecret,
          }),
        }
      );
      if (!verifyRes.ok) {
        return { ok: false, error: "Current password is incorrect." };
      }
      const verified = (await verifyRes.json()) as {
        access_token?: string;
        refresh_token?: string;
      };
      const freshToken = verified.access_token || supaSession.accessToken;
      const freshRefresh = verified.refresh_token || supaSession.refreshToken;

      const userPatch: {
        password?: string;
        email?: string;
        data: { full_name: string };
      } = {
        data: { full_name: cleanUsername },
      };
      if (hasNewSecret) {
        userPatch.password = nextSecret;
      }
      const emailChanged =
        Boolean(cleanNewEmail) &&
        cleanNewEmail.toLowerCase() !== supaSession.email.toLowerCase();
      if (emailChanged) {
        userPatch.email = cleanNewEmail;
      }

      const res = await fetchWithTimeout(`${supa.url}/auth/v1/user`, {
        method: "PUT",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${freshToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(userPatch),
      });
      const resBody = (await res.json().catch(() => ({}))) as {
        email?: string;
        new_email?: string;
        msg?: string;
        error_description?: string;
      };
      if (!res.ok) {
        return {
          ok: false,
          error:
            resBody.error_description ||
            resBody.msg ||
            "Failed to update Admin login details.",
        };
      }

      await fetchWithTimeout(
        `${supa.url}/rest/v1/profiles?id=eq.${encodeURIComponent(supaSession.userId)}`,
        {
          method: "PATCH",
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${freshToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ full_name: cleanUsername }),
        }
      );

      const confirmedEmail = resBody.email || supaSession.email;
      const emailConfirmationPending = Boolean(
        emailChanged &&
          resBody.new_email &&
          confirmedEmail.toLowerCase() !== cleanNewEmail.toLowerCase()
      );

      setSupabaseSession({
        ...supaSession,
        accessToken: freshToken,
        refreshToken: freshRefresh,
        email: confirmedEmail,
      });
      if (getRememberMePreference()) {
        setRememberedAdminEmail(confirmedEmail);
      }
      void cacheVerifiedOfflineAdmin({
        username: confirmedEmail,
        displayName: cleanUsername,
        secret: hasNewSecret ? nextSecret : input.currentSecret,
      });
      return {
        ok: true,
        userName: cleanUsername,
        email: confirmedEmail,
        emailConfirmationPending,
      };
    } catch {
      return { ok: false, error: "Unable to reach authentication server." };
    }
  }

  const currentValid = await verifyLocalSecret(input.currentSecret);
  if (!currentValid) {
    return { ok: false, error: "Current password / PIN is incorrect." };
  }

  const effectiveSecret = hasNewSecret ? nextSecret : input.currentSecret;
  const salt = generateSaltHex();
  const passwordHash = await sha256Hex(`${salt}:${effectiveSecret}`);
  writeStoredCreds({
    username: cleanUsername,
    salt,
    passwordHash,
    updatedAt: new Date().toISOString().slice(0, 19).replace("T", " "),
  });
  if (getRememberMePreference()) {
    setRememberedAdminEmail(cleanUsername);
  }

  return { ok: true, userName: cleanUsername, email: cleanUsername };
}
