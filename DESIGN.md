# DESIGN.md — Ceylon Oil Mill POS & Operations Architecture

## 1. Architectural Overview

The application is designed around a **UI → Store Guard → Pure Domain Transition → Persistent Storage / Sync Outbox** architecture so business invariants stay isolated from React rendering and remain portable to PostgreSQL RPCs (`supabase/migrations/003_data_integrity.sql`).

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ React UI (16 Feature Screens in src/features/)                            │
│  • Full-screen responsive AppShell (Sidebar + TopBar + Fluid Workspace)   │
│  • Synchronous submit locks (postingRef) + disabled button states         │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │
                                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ MillProvider Store (src/store/millStore.tsx)                              │
│  1. Session & Role Guard: authorizeMutation() (src/store/securityGuards)  │
│  2. Idempotency Guard: claimClientTxnId()                                 │
│  3. Input Sanitization: src/lib/validation.ts                             │
│  4. Pure State Transition: src/store/domainTransitions.ts                 │
│  5. Fixed-Point Calculations: src/lib/accounting.ts                       │
│  6. Persistence: localStorage + auto-backup snapshot + syncOutbox         │
└───────────────┬───────────────────────────────┬───────────────────────────┘
                │                               │
                ▼                               ▼
┌───────────────────────────────┐ ┌─────────────────────────────────────────┐
│ Thermal Print & Labels        │ │ Cloud & Desktop Targets (Ready)         │
│  • ReceiptSheet (80mm / 58mm) │ │  • Supabase PostgreSQL + Auth + RLS     │
│  • ESC/POS Bytes (escpos.ts)  │ │  • Deno Edge Function (rate-limited)    │
│  • Code 128 SVG Barcodes      │ │  • Electron + SQLite Offline Cache      │
└───────────────────────────────┘ └─────────────────────────────────────────┘
```

---

## 2. UI / UX Design System

- **Color Palette (`src/index.css`)**:
  - Primary Brand / Sidebar: Deep Ceylon Forest (`#163A2B`, hover `#2A4236`)
  - Workspace Background: Warm Off-White (`#F4F5F0`)
  - Elevated Cards & Modals: Crisp White (`#FFFFFF`) with subtle `1px` borders
  - Status & Accents: Emerald Primary, Warm Gold (`reprint` / `offline` / warning badges), Crimson (`void` / `cancelled` / alerts)
- **Typography & Numeric Precision**:
  - Clean sans-serif UI typography paired with `tabular-nums` on all LKR currency amounts, KG weights, and liter volumes.
  - Monospace thermal typography (`font-mono`) inside `ReceiptSheet`.
- **Responsive Full-Screen Layout (`src/components/layout/AppShell.tsx`)**:
  - Fluid viewport container (`h-screen w-screen overflow-hidden`) with collapsible desktop/mobile sidebar drawer and independently scrollable main workspace so POS & Purchasing fill any monitor cleanly without horizontal overflow.
- **High-Speed POS & Purchasing Ergonomics**:
  - `SalesPosScreen`: Keyboard-wedge USB barcode scanning + instant bottle quick-add tiles + `Enter`-ready checkout & thermal receipt print.
  - `PurchasingScreen`: Quick material selector cards (`Amu pol`, `DC coconut`, `Koppara`), supplier/walk-in seller selection, gross/tare/net KG calculation, and 1-step **Confirm purchase & print (`Enter`)** flow.

---

## 3. Cross-Module Domain Data Flow

Every financial and stock movement maintains strict conservation across connected ledgers:

1. **Purchasing ↔ Suppliers ↔ Raw Materials ↔ Cash Register**
   - Net KG = `grossWeightKg - tareWeightKg` (`tareWeightKg < grossWeightKg`).
   - Confirmed purchase increments `rawMaterials[id].stockKg`, recalculates weighted-average cost (`avgCostPerKg`), adds payable balance (`Credit`) or logs `Cash Register` outflow (`Cash`), and creates an immutable `PurchaseBill` snapshot.
   - Purchase void/cancellation verifies sufficient raw material remains unconsumed before reversing stock, supplier balance, or cash inflow.
2. **Production ↔ Raw Materials ↔ Bulk Oil Tank**
   - Production batch validates raw material stock in integer grams, deducts input KG, adds extracted `bulkOilL`, computes conversion yield (rejecting physically impossible yields), updates bulk oil weighted-average cost/liter, and logs batch history.
3. **Bottling ↔ Bulk Oil Tank ↔ Bottle Products (`SKU`)**
   - Validates `bottles * litersPerBottle <= bulkOilL` using integer milliliters.
   - Deducts `bulkOilL`, increments `bottleProducts[id].stockBottles`, updates unit cost per bottle, and records a `StockLedgerEntry` (`bottling_transfer`).
4. **Sales POS ↔ Bottle Products ↔ Cash Register ↔ Profit & Loss**
   - Validates positive integer quantities and available `stockBottles`.
   - Computes `subtotalLkr`, `discountLkr`, `totalAmountLkr`, `tenderedLkr`, `changeLkr`, and snapshots `unitPriceLkr` and `unitCostLkr` onto `SaleBill.items` so future price changes never mutate past bills.
   - Deducts bottle stock, logs `Cash Sale` inflow (for Cash payments), and writes `StockLedgerEntry` (`finished_goods_sale`).
   - Partial returns (`processSaleReturn`) cap cumulative returns at `qty - returnedQty`, refund pro-rata after discounts, and restock bottles.
   - Cancellations (`cancelSale`) restore unreturned stock and record a `Sale Cancellation` cash outflow.
5. **Expenses & Payroll ↔ Cash Register ↔ Profit & Loss (`src/lib/accounting.ts`)**
   - `Profit & Loss` is computed strictly from real operational records:
     - **Sales Revenue** = completed/partial-return bill totals minus refunds.
     - **COGS** = sold bottle COGS minus returned bottle COGS.
     - **Operating Expenses** = only expenses where `includeInPnl === true` (excluding raw-material inventory purchases to prevent double-counting with COGS).
     - **Employee Salaries** = gross payroll earnings (`Monthly Salary`, `Daily Wage`, `Overtime`, `Allowance`) excluding cash-settlement/advance entries (`Advance`, `Salary Payment`) to prevent double-counting.

---

## 4. Customizable Thermal Receipt Engine

Defined in [`HardwareSettings`](src/types/system.ts) and rendered identically in [`ReceiptSheet`](src/components/pos/ReceiptSheet.tsx) and [`buildEscPosPayload`](src/lib/escpos.ts):

- **Header**: `shopName`, `receiptHeaderTagline`, `shopAddress`, `shopPhone`, `receiptHeaderExtra`, `saleBillTitle`, `purchaseBillTitle`, `showHeaderContact`, `showBillTitle`.
- **Layout & Body Visibility**: `printerWidth` (`80 mm Thermal` | `58 mm Thermal`), `receiptHeaderAlign` (`center` | `left`), `billFontSize` (`compact` | `standard` | `large`), `billDividerStyle` (`dashed` | `solid` | `none`), `showDateTime`, `showPartyDetails`, `showCashierOrRef`, `showWeightBreakdown`, `showBarcode`, `showSignatureLine`.
- **Footer**: `receiptFooterLine1`, `receiptFooterLine2`, `receiptFooterLine3`.
- **Print Isolation**: `triggerIsolatedPrint()` dynamically applies `@media print { @page { margin: 0; } }` during receipt/label printing so browsers omit page timestamps and titles while keeping A4 report printing margins intact.

---

## 5. Authentication & Security Architecture

- **Admin-Only Interactive Login (`src/lib/authService.ts`, `src/features/auth/LoginScreen.tsx`)**:
  - Local mode validates Admin username + secret against a salted SHA-256 digest (`crypto.subtle.digest`) persisted under `ceylon_oil_mill_admin_creds_v1`.
  - Admin can change username & password/PIN from **Settings → Admin account & password** (`updateAdminAccount`), requiring current password verification and logging `ADMIN_CREDENTIALS_UPDATED` without logging secrets.
  - Supabase mode (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`) authenticates via `/auth/v1/token` and checks authoritative `profiles.role === 'Admin'`.
- **Session Lifecycle**: 8-hour absolute max age (`SESSION_MAX_AGE_MS`) and 15-minute inactivity timeout (`IDLE_TIMEOUT_MS`), validated at boot, on route navigation, and before every mutation.
- **Database & Edge Hardening (`supabase/`)**:
  - `001_initial_schema.sql`: Core relational schema + non-negative stock checks + `client_txn_id` uniqueness.
  - `002_security_hardening.sql`: RLS policies across tables + `current_user_role()` + server-side `check_rate_limit()` buckets.
  - `003_data_integrity.sql`: Immutable `audit_logs` trigger + `FOR UPDATE` transactional RPCs (`post_sale_atomic`, etc.).
  - `supabase/functions/rate-limited-api/index.ts`: Strict origin allowlist CORS, payload caps (2 MB), and per-route rate limiting (`auth-login`, `password-reset`, `admin-action`, `backup-upload`, `pos-transaction`).
