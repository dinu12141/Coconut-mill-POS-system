# SKILL.md — Agentic Engineering Skills Catalog

Use these domain-specific skills when extending or maintaining **Ceylon Oil Mill POS & Operations**. Load the matching skill section before touching the corresponding subsystem.

---

## Skill 1: `pos-inventory-and-accounting`
**When to use**: Adding or modifying sales, coconut purchasing, production, bottling, stock adjustments, returns, cancellations, expenses, payroll, or P&L calculations.

**Target files**:
- `src/lib/accounting.ts`
- `src/store/domainTransitions.ts`
- `src/store/millStore.tsx`
- `tests/integrity.test.ts`

**Procedure**:
1. Express all new domain inputs in canonical units (`kg` via `kgToGrams`, `L` via `litersToMl`, `LKR` via `lkrToCents`).
2. Validate inputs with `src/lib/validation.ts` (`validatePositiveNumber`, `validatePositiveInt`, `validateRequiredText`, `validateDateString`).
3. Check available balances *before* applying updates; if any invariant fails (e.g., negative stock, yield > 100%, return qty > remaining qty, voiding already-consumed stock), return `{ ok: false, error }` without mutating state.
4. Generate/accept `clientTxnId` and wire `claimClientTxnId` in `millStore.tsx` plus a synchronous `postingRef` lock in the calling React form.
5. Append a `StockLedgerEntry` (for oil/bottle changes), `CashRegisterEntry` (if cash moved), and `AuditLogEntry` (with `txnId`, `txnType`, `previousValues`, `updatedValues`, `reason`).
6. Add a regression test in `tests/integrity.test.ts` and verify via `npm.cmd test`.

---

## Skill 2: `security-auth-and-rbac`
**When to use**: Changing login behavior, session rules, Admin credential management, protected routes, input sanitization, backup restore, or CSP/security headers.

**Target files**:
- `src/lib/authService.ts`
- `src/lib/rbac.ts`
- `src/store/securityGuards.ts`
- `src/lib/validation.ts`
- `src/lib/backupRecovery.ts`
- `src/lib/monitoring.ts`
- `vite.config.ts` & `electron/main.ts`
- `tests/security.test.ts`

**Procedure**:
1. Keep interactive login restricted to `Admin` in `LoginScreen.tsx` and `authenticateStaff()`, hashing local credentials with Web Crypto salted SHA-256 (`crypto.subtle.digest`) and rejecting non-Admin Supabase profiles.
2. Require current secret verification in `updateAdminCredentials()` before rotating Admin username or password.
3. Never pass raw unredacted secrets into `AuditLogEntry` or `captureSecurityEvent()`.
4. When adding fields to `MillState` or `HardwareSettings`, ensure `loadInitialState()` and `restoreFromBackup()` merge defaults safely and sanitize imported strings against `< >` and control characters.
5. Verify with `npm.cmd test` (all security specs in `tests/security.test.ts`).

---

## Skill 3: `receipt-format-and-escpos`
**When to use**: Modifying 80 mm / 58 mm thermal receipts, print CSS isolation, Code 128 barcodes, ESC/POS buffers, or Settings Bill Format Customizer controls.

**Target files**:
- `src/types/system.ts` (`HardwareSettings`)
- `src/store/seedData.ts`
- `src/components/pos/ReceiptSheet.tsx`
- `src/features/pos/ReceiptModal.tsx`
- `src/lib/escpos.ts`
- `src/features/settings/SettingsScreen.tsx`
- `src/index.css`

**Procedure**:
1. Add any new format property to `HardwareSettings` and provide sensible defaults in `INITIAL_MILL_STATE.hardware`.
2. Sanitize and validate the field in `millStore.tsx` (`updateHardwareSettings`) using `sanitizeBillInput` (avoid trimming trailing spaces during keystrokes; trim on explicit Save).
3. Render the setting consistently in **both** `ReceiptSheet.tsx` (HTML/CSS print view) and `buildEscPosPayload()` in `src/lib/escpos.ts`.
4. Wire live-preview controls into `SettingsScreen.tsx` (`Bill format & receipt customizer`) with `printable={false}` on the preview instance so only `ReceiptModal` carries `.print-receipt-area`.
5. Update Test 10 in `tests/security.test.ts` and run `npm.cmd test` + `npm.cmd run build`.

---

## Skill 4: `supabase-postgres-sync`
**When to use**: Connecting a live Supabase project, extending PostgreSQL tables/RLS policies, writing atomic RPCs, or updating Edge Functions.

**Target files**:
- `supabase/migrations/001_initial_schema.sql`
- `supabase/migrations/002_security_hardening.sql`
- `supabase/migrations/003_data_integrity.sql`
- `supabase/functions/rate-limited-api/index.ts`
- `src/lib/syncEngine.ts`
- `docs/SECURITY_ARCHITECTURE.md`

**Procedure**:
1. Add schema changes as numbered forward migrations (`004_*.sql`), never modifying applied migration semantics silently.
2. Enforce `CHECK` constraints (`>= 0` stock, positive prices/weights), `UNIQUE (client_txn_id)`, and `ENABLE ROW LEVEL SECURITY` on every new table.
3. Wrap multi-table financial/stock operations in `SECURITY DEFINER` PL/pgSQL functions with `set search_path = public`, `current_user_role()` check, and `FOR UPDATE` row locks.
4. Keep rate limiting and CORS origin allowlisting inside PostgreSQL `check_rate_limit()` and `supabase/functions/rate-limited-api/index.ts`.
5. Update `docs/SECURITY_ARCHITECTURE.md` and `docs/sdlc/04_DEPLOYMENT_AND_RUNBOOK.md` to match.
