# AGENT.md — Agentic Engineering Contract

This repository uses an **Agentic SDLC**. Any AI coding agent or contributor modifying **Ceylon Oil Mill POS & Operations** must read and obey these rules before editing files.

---

## 1. Required Reading Before Making Changes

1. [`README.md`](README.md) — system capabilities, setup, and scripts
2. [`DESIGN.md`](DESIGN.md) — module boundaries, data flow, and security layers
3. [`SKILL.md`](SKILL.md) — domain-specific implementation procedures
4. [`docs/SECURITY_ARCHITECTURE.md`](docs/SECURITY_ARCHITECTURE.md) — honest frontend vs. backend boundary

---

## 2. Core Architectural Rules

### 2.1 Preserve Layer Separation
- **Pure Business Logic (`src/store/domainTransitions.ts`, `src/lib/accounting.ts`)**: All inventory, sales, purchasing, production, bottling, return, cancellation, expense, and payroll calculations must live in pure functions that return structured `{ ok, error, nextState }` results with zero partial mutation on failure.
- **Store Orchestration (`src/store/millStore.tsx`)**: Every mutation must run through `ensureAuthorized(...)`, `claimClientTxnId(...)`, validation/sanitization, and the matching pure domain transition before updating React state or `localStorage`.
- **UI Components (`src/features/`, `src/components/`)**: Keep UI components focused on presentation, UX validation feedback, synchronous double-submit locking (`postingRef` / `submitting`), and navigation. Never compute inventory balances or financial totals ad-hoc inside UI screens when a helper in `src/lib/accounting.ts` exists.

### 2.2 Financial & Inventory Integrity Invariants
- **Never use raw floating-point arithmetic** for KG weights, liter volumes, or money calculations. Always use `kgToGrams`, `gramsToKg`, `litersToMl`, `mlToLiters`, `lkrToCents`, `centsToLkrRound`, and `roundCurrencyLkr` in `src/lib/accounting.ts`.
- **Never allow negative stock** (`rawMaterials.stockKg >= 0`, `bulkOilL >= 0`, `products.stockBottles >= 0`).
- **Keep historical bills immutable**: Updating product prices or coconut daily rates must only affect future bills; existing `SaleBill` and `PurchaseBill` rows store line-item prices/costs and totals at creation time.
- **Enforce idempotency**: Any transaction-creating flow (sales, purchases, returns, cancellations, production, bottling, stock adjustments, expenses, payroll, supplier payments, cash adjustments) must support `clientTxnId` deduplication via `claimClientTxnId()`.
- **Log structured audit diffs**: Adjustments, reversals, cancellations, price changes, and credential updates must append an `AuditLogEntry` (`previousValues`, `updatedValues`, `reason`, `user`, `timestamp`).

---

## 3. Security Non-Negotiables

1. **Secrets & Environment**:
   - Only public `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_SENTRY_DSN` may exist in client `.env`.
   - **Never** embed `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or private tokens in `src/` or `electron/`.
2. **Authentication & Sessions**:
   - Interactive UI authentication is **Admin-only** (`src/features/auth/LoginScreen.tsx`, `src/lib/authService.ts`), using salted SHA-256 locally (`crypto.subtle.digest`) or Supabase Auth with authoritative `profiles.role === "Admin"`.
   - Never log passwords, PINs, session tokens, or JWTs. Always redact sensitive patterns using `redactSensitiveText()` (`src/lib/monitoring.ts`).
   - Respect `SESSION_MAX_AGE_MS` (8 hours) and `IDLE_TIMEOUT_MS` (15 minutes).
3. **XSS, CSV & Backup Safety**:
   - Never use `dangerouslySetInnerHTML`, `eval`, or `new Function`.
   - Always neutralize CSV exports via `sanitizeCsvCell()` (`src/lib/validation.ts`) to prevent spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
   - Always validate imported JSON backups with `parseBackupFile()` (2 MB limit, `stripPrototypePollutionKeys()`, non-negative stock checks).
4. **Honest Security Claims**:
   - Client-side login cooldowns (`getLoginThrottleRemainingSeconds`) are **UX-only**. Real brute-force protection and rate limiting live in `supabase/migrations/002_security_hardening.sql` (`check_rate_limit`) and `supabase/functions/rate-limited-api/index.ts`. Never document frontend-only guards as security enforcement.

---

## 4. Receipt & Hardware Consistency

- `src/components/pos/ReceiptSheet.tsx` (visual/print receipt) and `src/lib/escpos.ts` (`buildEscPosPayload`) must remain synchronized whenever `HardwareSettings` changes.
- Both `SalesPosScreen` and `PurchasingScreen` must support rapid **Enter** confirmation + thermal receipt printing without blocking duplicate distinct transactions after reset.

---

## 5. Toolchain & Verification Gate

- **Shell Note (Windows)**: The workspace path contains `&` (`D:\Oil Mill POS & Operation System`). When invoking npm scripts from PowerShell, run `npm.cmd test` and `npm.cmd run build` (using `;` instead of `&&`).
- **Definition of Done (Every Task)**:
  1. Update SDLC documentation (`README.md`, `DESIGN.md`, `docs/sdlc/`) when architecture, schema, routes, or business rules change.
  2. Run `npm.cmd test` — **all security & integrity tests must pass (0 failed, 0 skipped)**.
  3. Run `npm.cmd run build` (`tsc -b && vite build`) — **0 TypeScript or bundle errors**.
  4. For any UI, POS flow, or layout change, complete the **Live Browser Visual & Manual QA Gate** (Section 6) before signing off.
  5. Never fabricate test counts or claim checks passed unless executed *after* the final edit.

---

## 6. Mandatory Live Browser & Visual Manual QA Gate

Whenever UI screens, layouts, billing flows, auth, receipts, or settings change, agents MUST run automated Playwright browser QA (`npm.cmd run test:e2e`, configured in [`playwright.config.ts`](playwright.config.ts) & [`tests/e2e/pos-qa.spec.ts`](tests/e2e/pos-qa.spec.ts)) and/or launch a visible browser walkthrough (`npm.cmd run test:e2e:headed` or `npm.cmd run dev -- --port 5175` + `/browser` Chrome DevTools):

1. **Admin Login & Responsive Full-Screen Check**:
   - Verify Desktop (`1440×900` / `1920×1080`) and Laptop/Tablet viewport layout without horizontal overflow, clipped cards, or sidebar overlap.
   - Verify no uncaught console errors or page runtime errors.
2. **Core POS & Inventory End-to-End Flows**:
   - Verify **Sales POS** bottle addition / barcode scan (`200000000050` / `+ Add to bill`) → pressing **Enter** completes the **Cash** sale directly (without intermediate Cash/Card/Bank popup), deducts `bulkOilL` by bottle volume, updates Cash Register & P&L, and opens auto-print Receipt Preview cleanly.
   - Verify **Global Quick Scan** (`TopBar` `F2` scan input) works from non-POS pages (e.g., `Overview` / `Reports`) and completes & prints cleanly on **Enter**.
   - Verify **Raw Materials** buy (`Purchasing`) increases stock & **Raw Materials** sell increases cash/revenue, and check **Profit & Loss** + **Reports**.
3. **Settings, Bill Formatter & Auto-Backup Engine**:
   - Verify customizable receipt header/footer changes apply cleanly to Receipt Preview, and verify **Auto-Backup & Daily Google Drive Engine** + **Run recovery test** pass cleanly in **Settings**.
