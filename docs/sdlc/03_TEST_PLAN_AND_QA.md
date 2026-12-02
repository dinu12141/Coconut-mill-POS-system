# 03 · Test Plan & Quality Assurance Matrix

**Test Runner**: `npm test` (`npm.cmd test` on Windows PowerShell) executes `node ./tests/run-security-tests.mjs`, which bundles TypeScript suites with `esbuild` and runs them via Node's built-in `node:test` runner.

---

## 1. Automated Security Test Suite (`tests/security.test.ts` — 10 Tests)

| # | Test Case | Verified Controls |
|---|---|---|
| 1 | RBAC least privilege | `canAccessRoute` & `hasPermission` across `Admin`, `Manager`, `Cashier`, `Staff` |
| 2 | Store mutation guard | `authorizeMutation` rejects unauthenticated, expired, idle, and unauthorized calls |
| 3 | Session boundary validation | `isSessionValid` exact expiry (`SESSION_MAX_AGE_MS`) & idle (`IDLE_TIMEOUT_MS`) cutoffs |
| 4 | Input validation & sanitization | `sanitizeText`, `sanitizeSearchQuery`, `validateRequiredText`, integers, positive decimals, calendar dates, barcodes, phones |
| 5 | CSV formula neutralization | `sanitizeCsvCell` escapes `=`, `+`, `-`, `@`, `\t`, `\r` and RFC-4180 quotes |
| 6 | Backup restore hardening | Rejects `> 2 MB` payloads, strips `__proto__`/`constructor`/`prototype`, rejects negative stock |
| 7 | Idempotency duplicate guard | `claimClientTxnId` blocks duplicate IDs while allowing separate legitimate IDs |
| 8 | Secure logging redaction | `redactSensitiveText` strips secrets, Bearer tokens, JWTs, and PINs |
| 9 | Admin-only salted auth & rotation | `authenticateStaff` & `updateAdminCredentials` verify salted SHA-256 hashes, enforce 5-attempt cooldown, reject old secrets after rotation |
| 10 | Receipt formatter | `buildEscPosPayload` renders custom headers, bill titles, weight toggles, signature lines, and 3-line footers |

---

## 2. Automated Data Integrity Suite (`tests/integrity.test.ts` — 8 Tests)

| # | Test Case | Verified Invariants |
|---|---|---|
| 1 | Sales & returns math | Fixed-point line totals, discounts, and pro-rata returns preventing over-refunds |
| 2 | Negative stock & rollback | Insufficient stock fails cleanly with zero partial state mutation |
| 3 | Purchase weight precision | Decimal KG gross/tare/net calculation without float drift + supplier balance accuracy |
| 4 | Production & bottling conservation | Raw KG → bulk oil L → bottled SKU conservation; rejects impossible extraction yields |
| 5 | Duplicate vs distinct sales | Duplicate `clientTxnId` blocked while two separate identical sales succeed |
| 6 | Safe cancellations / reversals | Voiding sales & purchases reverses stock/cash safely; blocks double-void and consumed-stock void |
| 7 | P&L & Cash Register accuracy | Real transaction totals, excludes inventory-cost expenses and salary advances from P&L |
| 8 | Immutability & audit diffs | Past bills stay unchanged after price updates; malformed inputs fail; structured diffs logged |

---

## 3. Manual / UI Acceptance Checklist (Pre-Release)

- [ ] **Login**: Only single **Admin Login** card is shown (`Screen 01 · Admin Login`); default credentials (`Nimal Perera` / `1234`) authenticate cleanly.
- [ ] **Admin Credential Rotation**: In **Settings → Admin account & password**, changing username + password succeeds with valid current secret, updates TopBar `Admin · <username>`, and new password works on next sign-in.
- [ ] **Fast Purchasing**: Select material (`Amu pol` / `DC coconut` / `Koppara`), enter KG weight, press **Enter** → Purchase completes and Receipt Preview opens; pressing **Enter** again opens print cleanly.
- [ ] **Sales POS**: Barcode scan / bottle tile add → Checkout → Thermal receipt preview renders without browser URL/timestamp header clutter.
- [ ] **Bill Customizer**: Changing header tagline, extra header info, signature toggle, and footer lines in **Settings → Bill format & receipt customizer** updates Live Preview immediately and persists into printed receipts.
- [ ] **Responsive Shell**: Sidebar collapses smoothly on smaller widths and main workspace fills viewport cleanly.

---

## 4. Release Verification Command

```powershell
npm.cmd test; if ($LASTEXITCODE -eq 0) { npm.cmd run build }
```
Both commands must exit with code `0` before shipping any change.
