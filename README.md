# Ceylon Oil Mill — POS & Operations Management System

An offline-first Point of Sale (POS), Coconut Purchasing, Oil Milling, Bottling, Accounting, and Inventory Management system built for Sri Lankan coconut oil mills using **React 19**, **TypeScript**, **Tailwind CSS v4**, **Electron** (desktop shell), and **Supabase** (PostgreSQL + Auth + Edge Functions).

---

## Core Modules (16 Operational Screens)

| Category | Modules |
|---|---|
| **POS & Purchasing** | `Overview`, `Sales POS` (barcode scan + instant print), `Purchasing` (gross/tare/net KG coconut buying + instant Enter print), `Sales history` |
| **Inventory & Mill** | `Oil stock` (bulk tank liters + bottled SKUs), `Raw materials` (`Amu pol`, `DC coconut`, `Koppara`), `Production` (extraction batches), `Bottling` (bulk-to-bottle packaging), `Products & prices` (Code 128 barcodes) |
| **Finance & Accounting** | `Suppliers` (payable ledger & settlements), `Expenses` (P&L vs non-P&L classification), `Staff & payroll` (salaries, wages, overtime, advances), `Profit & loss` (COGS-backed P&L), `Cash register` |
| **Reporting & Admin** | `Reports` (print-ready & CSV export with formula neutralization), `Settings` (hardware tests, customizable bill header/footer/layout, Admin credentials, offline sync, JSON backups & recovery tests) |

---

## Key Engineering Highlights

- **Zero-Drift Fixed-Point Math (`src/lib/accounting.ts`)**: All weights are computed in integer grams (`1 kg = 1,000 g`), oil volumes in integer milliliters (`1 L = 1,000 ml`), and currency intermediates in integer cents (`1 LKR = 100 cents`) to avoid JavaScript floating-point precision drift.
- **Transactional Integrity & Audit Trail (`src/store/domainTransitions.ts`)**: Prevents negative stock, blocks duplicate submissions via `clientTxnId` idempotency + synchronous UI locks, preserves historical bill pricing snapshots, and logs structured `previousValues` / `updatedValues` diffs for reversals and adjustments.
- **Customizable Thermal Receipts (`src/components/pos/ReceiptSheet.tsx`, `src/lib/escpos.ts`)**: Supports 80 mm and 58 mm thermal output, ESC/POS command buffer generation, Code 128 barcodes, and full customization of header details, layout toggles, and 3-line footers from **Settings**.
- **Admin-Only Local Auth & Supabase Ready (`src/lib/authService.ts`)**: Interactive login uses a single Admin account with salted SHA-256 verification locally (default `Nimal Perera` / `1234`, changeable in **Settings → Admin account & password**), or authenticates against Supabase Auth + PostgreSQL RLS (`role = 'Admin'`) when configured.

---

## Quick Start

### 1. Prerequisites
- **Node.js** (v20+ recommended; tested on Node v26)
- **npm**

### 2. Install & Run Locally
```bash
npm install
npm run dev
```
*(On Windows PowerShell, use `npm.cmd run dev`.)*

### 3. Build, Test, Vercel & Electron Desktop
```bash
# Run security + data integrity test suites (21 tests)
npm test

# Run full Playwright headless browser E2E QA suite
npm run test:e2e

# Watch Playwright QA visually in an open Chromium browser window
npm run test:e2e:headed

# Type-check & build Vercel/Web production bundle into dist/
npm run build

# Build offline Electron Desktop bundle (dist/ + dist-electron/)
npm run build:electron

# Launch offline Electron Desktop app locally
npm run electron:preview

# Build standalone Windows Desktop App (.exe portable & NSIS installer) into release/
npm run electron:dist
```

#### Hosting on Vercel
1. Connect the GitHub repo in **Vercel** (`vercel.json` is preconfigured for Vite SPA routing and CSP security headers).
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel **Project Settings → Environment Variables**.
3. Deploy — Vercel runs `npm run build` and serves `dist/`.

### 4. Optional Cloud & Monitoring Environment (`.env`)
Copy `.env.example` to `.env` when connecting Supabase or Sentry:
```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_SENTRY_DSN=
```
> **Security Rule:** Never place `SUPABASE_SERVICE_ROLE_KEY` or private secrets inside `VITE_*` variables. Keep service keys in Supabase Edge Function Secrets only.

---

## Project Structure

```text
├── README.md                              # Project overview & quick start
├── DESIGN.md                              # System architecture, UI/UX & data-flow design
├── AGENT.md                               # Agentic engineering rules & guardrails
├── SKILL.md                               # Domain & engineering skills for AI agents
├── .env.example                           # Public VITE_* environment template
├── vite.config.ts                         # Vite build + CSP & HTTP security headers
├── electron/                              # Desktop Electron wrapper & SQLite offline schema
│   ├── main.ts
│   ├── preload.ts
│   └── sqliteSchema.sql
├── supabase/                              # PostgreSQL schema, RLS, atomic RPCs & Edge Function
│   ├── migrations/
│   │   ├── 001_initial_schema.sql
│   │   ├── 002_security_hardening.sql
│   │   └── 003_data_integrity.sql
│   └── functions/rate-limited-api/index.ts
├── src/
│   ├── components/                        # Layout shell, UI primitives & ReceiptSheet
│   ├── config/navigation.ts               # 16-module navigation & screen registry
│   ├── features/                          # Domain feature screens
│   ├── lib/                               # Accounting, auth, RBAC, ESC/POS, validation, sync, backup
│   ├── store/                             # MillProvider state, pure domain transitions & seed data
│   └── types/system.ts                    # Canonical TypeScript domain interfaces
├── tests/                                 # Automated Node test runner + esbuild test suites
│   ├── run-security-tests.mjs
│   ├── security.test.ts
│   └── integrity.test.ts
└── docs/
    ├── SECURITY_ARCHITECTURE.md           # Frontend vs. server-side security boundary
    ├── CEYLON_OIL_MILL_SYSTEM_REPORT.md   # Feature & readiness report
    └── sdlc/                              # Full Agentic SDLC documentation
        ├── 01_PRD.md
        ├── 02_SDLC_WORKFLOW.md
        ├── 03_TEST_PLAN_AND_QA.md
        ├── 04_DEPLOYMENT_AND_RUNBOOK.md
        └── 05_CHANGELOG.md
```

---

## Agentic SDLC Documentation Index

1. **Overview**: [`README.md`](README.md)
2. **Product Requirements**: [`docs/sdlc/01_PRD.md`](docs/sdlc/01_PRD.md)
3. **Architecture & Design**: [`DESIGN.md`](DESIGN.md)
4. **Agent Operating Contract**: [`AGENT.md`](AGENT.md)
5. **Engineering Skills**: [`SKILL.md`](SKILL.md)
6. **Agentic SDLC Workflow**: [`docs/sdlc/02_SDLC_WORKFLOW.md`](docs/sdlc/02_SDLC_WORKFLOW.md)
7. **Security Architecture**: [`docs/SECURITY_ARCHITECTURE.md`](docs/SECURITY_ARCHITECTURE.md)
8. **QA & Test Plan**: [`docs/sdlc/03_TEST_PLAN_AND_QA.md`](docs/sdlc/03_TEST_PLAN_AND_QA.md)
9. **Deployment & Operations Runbook**: [`docs/sdlc/04_DEPLOYMENT_AND_RUNBOOK.md`](docs/sdlc/04_DEPLOYMENT_AND_RUNBOOK.md)
10. **Changelog**: [`docs/sdlc/05_CHANGELOG.md`](docs/sdlc/05_CHANGELOG.md)
