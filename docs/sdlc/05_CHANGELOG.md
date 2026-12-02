# 05 · Changelog

All notable engineering milestones in **Ceylon Oil Mill POS & Operations** are recorded here.

---

## [0.1.0] — Current Release

### Added
- **Customizable Bill Format System (`Settings → Bill format & receipt customizer`)**:
  - Editable receipt header (`shopName`, `receiptHeaderTagline`, `shopAddress`, `shopPhone`, `receiptHeaderExtra`, `saleBillTitle`, `purchaseBillTitle`), visibility toggles, alignment, font sizing, divider styles, signature lines, and 3-line customizable footer with live Sales & Purchase preview.
  - Shared `ReceiptSheet` component (`src/components/pos/ReceiptSheet.tsx`) synchronized with ESC/POS output (`src/lib/escpos.ts`), plus automatic suppression of browser page timestamp/title headers during isolated thermal printing.
- **Agentic SDLC Documentation Suite**:
  - Root `README.md`, `DESIGN.md`, `AGENT.md`, `SKILL.md`, and `docs/sdlc/` lifecycle specifications (`01_PRD.md` through `05_CHANGELOG.md`).
- **Admin-Only Authentication & Credential Rotation**:
  - Simplified `LoginScreen` to a single Admin login (`Screen 01 · Admin Login`) backed by Web Crypto salted SHA-256 credentials (`src/lib/authService.ts`) and in-app username/password rotation in `SettingsScreen`.
- **Full-Screen Responsive Layout**:
  - Updated `AppShell`, `Sidebar`, `TopBar`, `SalesPosScreen`, and `PurchasingScreen` for full-viewport desktop/POS scaling.
- **Streamlined High-Speed Coconut Purchasing**:
  - Simplified `PurchasingScreen` to select material, enter weight (KG), and press `Enter` to confirm & open instant print preview; fixed hook-ordering stability in `ReceiptModal`.
- **Security Hardening & Data Integrity Foundations**:
  - Fixed-point accounting (`src/lib/accounting.ts`), pure atomic transitions (`src/store/domainTransitions.ts`), `clientTxnId` idempotency, structured immutable audit logs, CSV injection neutralization, backup validation (`src/lib/backupRecovery.ts`), CSP headers (`vite.config.ts`, `electron/main.ts`), Supabase SQL migrations (`001`–`003`), Edge Function rate limiter, and 18 automated security + integrity tests.
