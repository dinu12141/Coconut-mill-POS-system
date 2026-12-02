# Ceylon Oil Mill POS — Security Architecture & Deployment Guide

## 1. Frontend Controls vs. Backend Controls (Honest Boundary)

This application can run standalone in **Demo / Offline Mode** (React + TypeScript + Vite + `localStorage`), or connected to **Supabase (PostgreSQL + Supabase Auth + Edge Functions)** and/or **Electron**.

| Security Control | What Runs in the Frontend Today | What MUST Run Server-Side (Backend) |
|---|---|---|
| **Authentication & Roles (RBAC)** | Demo Mode verifies PIN `1234` locally; when `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are set, [`src/lib/authService.ts`](../src/lib/authService.ts) authenticates against `/auth/v1/token` and fetches authoritative role from `profiles` (ignoring any client-selected role). | Supabase Auth password/JWT verification + `profiles.role` check inside PostgreSQL RLS policies (`002_security_hardening.sql`). Demo Mode is NOT real authentication and must be disabled in production by configuring `.env`. |
| **Route & Action Authorization** | [`src/App.tsx`](../src/App.tsx), [`src/lib/rbac.ts`](../src/lib/rbac.ts), and [`src/store/millStore.tsx`](../src/store/millStore.tsx) enforce 4-role RBAC (`Admin`, `Manager`, `Cashier`, `Staff`), block direct route switching, remove unauthenticated role-toggling, and log `AUTHZ_DENIED`. | PostgreSQL Row Level Security (`002_security_hardening.sql`) and `post_sale_atomic()` RPC role enforcement. Client JS checks improve UX and prevent accidental misuse, but attackers can bypass client checks without RLS. |
| **Session Lifecycle** | 8-hour max session age (`SESSION_MAX_AGE_MS`) and 15-minute inactivity lock (`IDLE_TIMEOUT_MS`) checked on startup, every 30s, and before every store mutation. | Supabase Auth JWT expiry & refresh-token revocation in Supabase Auth settings. |
| **Rate Limiting & Abuse Protection** | [`src/lib/authService.ts`](../src/lib/authService.ts) enforces a **UX-only** 5-attempt / 30-second client cooldown on failed login attempts. | Real server-side rate limiting is implemented in PostgreSQL `check_rate_limit()` (`002_security_hardening.sql`) and [`supabase/functions/rate-limited-api/index.ts`](../supabase/functions/rate-limited-api/index.ts) for `auth-login`, `password-reset`, `admin-action`, `backup-upload`, and `pos-transaction`, alongside Supabase Auth built-in brute-force limits. |
| **Input Validation & Sanitization** | [`src/lib/validation.ts`](../src/lib/validation.ts) validates required text, lengths, integer/positive numbers, calendar dates, phone/barcodes, strips control/angle-bracket chars, strips `__proto__`/`constructor`/`prototype` on backup JSON, and neutralizes CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`). | PostgreSQL `CHECK` constraints (`>= 0` stock, positive weights/prices, tare < gross, string length checks) + RPC validation inside `post_sale_atomic()`. |
| **Duplicate Request Protection** | Synchronous `postingRef` + React `submitting` disabled button state + unique `clientTxnId` tracking across sales, purchases, returns, production, bottling, stock adjustments, expenses, payroll, supplier payments, and cash adjustments. | PostgreSQL `UNIQUE (client_txn_id)` constraints and idempotent lookup inside `post_sale_atomic()`. |

## 2. Environment Variables & Secrets Checklist

- Frontend Vite variables MUST start with `VITE_` (`envPrefix: "VITE_"` in `vite.config.ts`).
- Only put the public **Supabase URL** (`VITE_SUPABASE_URL`) and public **Supabase Anon Key** (`VITE_SUPABASE_ANON_KEY`) and optional **Sentry DSN** (`VITE_SENTRY_DSN`) in `.env`.
- **NEVER** put `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or SMTP credentials in `.env` files bundled by Vite. Keep them strictly in Supabase Edge Function Secrets (`supabase secrets set`).

## 3. Security Headers in Production Hosting

`vite.config.ts` applies `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and strict `Content-Security-Policy` (`script-src 'self'; frame-ancestors 'none'`) for Vite `preview` and Electron production builds (`electron/main.ts`).

When deploying static `dist/` behind Nginx, Vercel, or Cloudflare Pages, configure the host to serve those exact response headers on all HTML/asset responses, and set `ALLOWED_ORIGINS` in the Supabase Edge Function to your production origin(s).
