# 01 · Product Requirements Document (PRD)

**Product**: Ceylon Oil Mill — POS & Operations Management System  
**Version**: 0.1.0  
**Primary Operator**: Mill Owner / Single Admin (`Admin` role)

---

## 1. Problem Statement & Goals

Sri Lankan coconut oil mills manage continuous workflows across raw coconut procurement (`Amu pol`, `DC coconut`, `Koppara`), extraction milling, bulk oil tank tracking, bottling into retail/wholesale SKUs, fast barcode POS billing, supplier settlements, expenses, payroll, and cash register reconciliation.

**Objectives**:
1. Provide a fast, single-Admin desktop/web POS that completes coconut purchases and bottled oil sales with minimal keystrokes (`Enter` to confirm & print).
2. Guarantee strict inventory conservation (no negative stock, atomic updates, mass/volume validation) and zero floating-point drift in LKR accounting.
3. Operate offline-first with JSON/SQLite resilience while maintaining drop-in readiness for Supabase PostgreSQL + Auth + RLS.
4. Allow full customization of thermal receipt headers, layouts, and footers directly inside Settings.

---

## 2. Functional Requirements (FR)

| ID | Module | Requirement | Status |
|---|---|---|---|
| **FR-01** | Auth & Account | Single Admin login with salted SHA-256 verification locally (or Supabase Auth `role='Admin'`), 8h max session / 15m idle lock, and Settings UI to change Admin username & password/PIN. | Implemented |
| **FR-02** | Sales POS | USB keyboard-wedge barcode scan + quick bottle tiles, customer label, payment method (`Cash`/`Card`/`Bank Transfer`), discounts, tendered/change calculation, and `Enter`-driven thermal receipt print. | Implemented |
| **FR-03** | Purchasing | Quick raw-material selector (`Amu pol`, `DC coconut`, `Koppara`), supplier/walk-in seller, gross/tare/net KG calculation, daily rate override, and `Enter` bill confirmation & print. | Implemented |
| **FR-04** | Inventory & Milling | Track `rawMaterials` (KG + avg cost), `bulkOilL` tank, and `bottleProducts` (stock + cost + Code 128 barcode); validate extraction yields and bottling transfers. | Implemented |
| **FR-05** | Reversals & Audit | Safe sale returns (`Partial Return`/`Returned`), non-destructive sale/purchase cancellations, stock adjustments, and immutable audit diffs (`previousValues`, `updatedValues`, `reason`). | Implemented |
| **FR-06** | Finance & P&L | Supplier balances & settlements, operating expenses (`includeInPnl` separation), staff salaries/wages/advances, cash register ledger, and transaction-driven Monthly P&L. | Implemented |
| **FR-07** | Bill Customizer | Configure receipt header (`shopName`, tagline, address, phone, extra BR/contact, custom bill titles), body toggles, alignment, font size, divider style, and 3 footer lines with live preview. | Implemented |
| **FR-08** | Reports & Backups | Print-ready reports, CSV exports with formula neutralization, JSON state backup/restore (2 MB cap + prototype pollution stripping), and automated recovery self-test. | Implemented |

---

## 3. Non-Functional Requirements (NFR)

- **Precision**: Fixed-point integer scaling (`1 kg = 1,000 g`, `1 L = 1,000 ml`, `1 LKR = 100 cents`).
- **Responsiveness**: Full-viewport responsive `AppShell` adapting cleanly across laptop, desktop POS, and smaller viewports without horizontal page clipping.
- **Security**: CSP headers (`vite.config.ts`, `electron/main.ts`), input sanitization, CSV formula neutralization, idempotent `clientTxnId`, and SQL migrations with RLS + server-side rate limits (`supabase/`).
- **Offline Continuity**: Uninterrupted local billing with `syncOutbox` queuing when offline (`simulateOffline` / network offline).
