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

### B. Electron Desktop App (`electron/`)
- Security posture in [`electron/main.ts`](../../electron/main.ts):
  - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`
  - Navigation locked (`will-navigate` allowlist + `setWindowOpenHandler` deny)
  - Strict production `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `connect-src 'self' https://*.supabase.co wss://*.supabase.co`)
  - Offline SQLite schema defined in [`electron/sqliteSchema.sql`](../../electron/sqliteSchema.sql).

---

### C. Supabase Cloud Backend (Recommended for Multi-User / Production Audit)
1. **Run SQL Migrations in order**:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_security_hardening.sql`
   - `supabase/migrations/003_data_integrity.sql`
2. **Deploy Edge Function**:
   ```bash
   supabase secrets set SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... ALLOWED_ORIGINS=https://your-pos-domain.com
   supabase functions deploy rate-limited-api
   ```
3. **Configure Frontend `.env`** (public keys only — see `.env.example`):
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   VITE_SENTRY_DSN=
   ```
4. **Provision Admin User**: Create the owner's Auth user in Supabase Auth and set `profiles.role = 'Admin'`.

---

## 2. Backup, Recovery & Incident Runbook

- **Automated Snapshots**: Every state mutation writes a recovery snapshot (`ceylon_oil_mill_auto_backup_v1`).
- **Manual Backup**: Use **Settings → Export JSON backup** daily or before upgrades.
- **Recovery Self-Test**: Click **Settings → Run recovery test** to verify round-trip serialization, non-negative bulk/bottle/raw stock, unique barcodes, and unique bill numbers.
- **Restore**: Click **Settings → Restore backup** (enforces `.json`, 2 MB cap, prototype-pollution stripping, and active-session preservation).
- **Unexpected Runtime Error**: `ErrorBoundary` displays a safe recovery screen without exposing stack traces or secrets in production UI; click **Reload POS workspace**.
