# 04 · Deployment & Operations Runbook

## 1. Deployment Topologies

### A. Local / Single-PC Web POS (Standalone)
- **Use case**: Single checkout terminal using local browser persistence + JSON auto-backups.
- **Run**:
  ```powershell
  npm.cmd install
  npm.cmd run dev -- --port 5175
  ```
- **Production static build & hardened preview**:
  ```powershell
  npm.cmd run build
  npm.cmd run preview
  ```
- **Default Admin Credentials**: Username `Nimal Perera`, Password/PIN `1234`. Rotate immediately after first login via **Settings → Admin account & password**.

---

### B. Electron Desktop App — Offline-First Windows Executable (`electron/`)
- Security & offline posture in [`electron/main.ts`](../../electron/main.ts) and [`electron/preload.ts`](../../electron/preload.ts):
  - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`
  - Navigation locked (`will-navigate` allowlist + `setWindowOpenHandler` deny) + single-instance window lock
  - Strict production `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `connect-src 'self' https://*.supabase.co wss://*.supabase.co`)
  - **Durable Local Disk Persistence**: State mirrors atomically to `%APPDATA%/Ceylon Oil Mill POS/pos-data/mill-state.json` (plus `.bak.json`) so sales, bulk stock, and reports work 100% offline.
  - **Offline Admin Sign-In Fallback**: Works offline via cached salted SHA-256 credentials (or initial local Admin `Nimal Perera` / `1234` before first online Supabase login).
- **Commands (Windows PowerShell)**:
  ```powershell
  # Build desktop main/preload + offline Vite bundle (dist/ + dist-electron/)
  npm.cmd run build:electron

  # Launch Desktop App locally
  npm.cmd run electron:preview

  # Package standalone Windows Desktop App & Installer into release/
  npm.cmd run electron:dist
  ```

---

### C. Vercel Web Hosting (`vercel.json`)
- Configured in [`vercel.json`](../../vercel.json) with:
  - Framework: `vite`, Build Command: `npm run build`, Output Directory: `dist`
  - SPA rewrites to `/index.html` (preserving static `/assets/*` files)
  - Hardened HTTP security headers & CSP (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, Supabase `connect-src`)
- **Vercel Setup Steps**:
  1. Import `dinu12141/Coconut-mill-POS-system` in Vercel Dashboard.
  2. Add Environment Variables under **Settings → Environment Variables**:
     - `VITE_SUPABASE_URL`
     - `VITE_SUPABASE_ANON_KEY`
     - `VITE_SENTRY_DSN` (optional)
  3. Deploy (`main` branch auto-deploys cleanly with `vercel.json`).
  4. *(Optional)* In Supabase Auth **URL Configuration**, add your `https://<your-project>.vercel.app` URL under Site URL / Redirect URLs.

---

### D. Supabase Cloud Backend (Multi-Device Sync & Audit)
1. **SQL Migrations (`supabase/migrations/001`–`007`)** already applied for tables, RLS, atomic RPCs, and bulk-oil / raw-material accounting.
2. **Edge Function**: `rate-limited-api` deployed on Supabase (`ALLOWED_ORIGINS` includes your Vercel domain).
3. **Frontend `.env`** (public keys only — see `.env.example`):
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   VITE_SENTRY_DSN=
   ```

---

## 2. Backup, Recovery & Incident Runbook

- **Automated Snapshots**: Every state mutation writes a recovery snapshot (`ceylon_oil_mill_auto_backup_v1`).
- **Manual Backup**: Use **Settings → Export JSON backup** daily or before upgrades.
- **Recovery Self-Test**: Click **Settings → Run recovery test** to verify round-trip serialization, non-negative bulk/bottle/raw stock, unique barcodes, and unique bill numbers.
- **Restore**: Click **Settings → Restore backup** (enforces `.json`, 2 MB cap, prototype-pollution stripping, and active-session preservation).
- **Unexpected Runtime Error**: `ErrorBoundary` displays a safe recovery screen without exposing stack traces or secrets in production UI; click **Reload POS workspace**.
