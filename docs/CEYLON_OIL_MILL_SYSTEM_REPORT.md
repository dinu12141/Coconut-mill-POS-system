# Ceylon Oil Mill POS & Operations System — සම්පූර්ණ විශේෂාංග, ආරක්ෂාව සහ Production සූදානම් වාර්තාව

**දිනය:** 2026-12-02  
**පද්ධතිය:** Ceylon Oil Mill Management System (React 19 + TypeScript + Vite + Tailwind CSS + Electron/Supabase Ready)  
**Test & Build තත්ත්වය:** `npm test` **17 / 17 සමත්** | `npm run build` (`tsc -b && vite build`) **සමත් (0 errors)**  

---

## 1. පද්ධතියට එක් කර ඇති සියලුම Business Features (Screens 23 / Modules 16)

1. **Staff Login & Role Access (`01 Login`)**: `Admin`, `Manager`, `Cashier`, `Staff` යන තනතුරු 4 සඳහා authentication සහ permission control.
2. **Business Overview Dashboard (`02 Dashboard`)**: දෛනික විකුණුම්, තෙල් තොගය (Bulk + Packed), අමුද්‍රව්‍ය තොගය, මාසික ලාභය (Admin/Manager සඳහා පමණක් සීමා කර ඇත), සතිපතා විකුණුම් ප්‍රස්ථාරය සහ low-stock alerts.
3. **Sales POS & Hardware (`03 Sales POS`, `18 Checkout`, `19 Receipt`)**:
   - USB Barcode Scanner (Keyboard Wedge) සහ Code 128 barcodes.
   - ප්‍රමාණය × ඒකක මිල, bill discount (වට්ටම්), Cash/Card/Bank Transfer ගෙවීම්, ඉතිරි මුදල් ගණනය.
   - 80 mm / 58 mm ESC/POS thermal receipt printing සහ reprint (reprint කිරීමේදී තොග හෝ ආදායම වෙනස් නොවේ).
4. **Coconut Purchasing (`04 Purchase POS`, `20 Purchase Prices`)**:
   - අමු පොල්, DC පොල්, කොප්පරා KG අනුව මිලදී ගැනීම (`Gross − Tare = Net KG`).
   - Registered suppliers හෝ Walk-in sellers (Cash හෝ Credit).
   - Admin/Manager සඳහා දෛනික මිල වෙනස් කිරීම (පැරණි බිල්පත් වල මිල නොවෙනස්ව පවතී) සහ Purchase Void/Cancellation පහසුකම.
5. **Oil Stock Management (`05 Oil Inventory`, `22 Stock Adjustment`)**:
   - Bulk Oil Tank (ලීටර්) සහ Bottled Oil Stock වෙන වෙනම පෙන්වීම (`Total = Bulk + Bottled`).
   - Reason සහ user timestamp සහිත Opening Stock / Stock Adjustments (Admin/Manager පමණි).
6. **Raw Materials (`06 Raw Materials`)**: අමු පොල්, DC පොල්, කොප්පරා තත්කාලීන KG තොගය, weighted average cost සහ incoming lots ඉතිහාසය.
7. **Oil Production (`07 Production`)**: නිෂ්පාදන batch එකකදී වැය කළ අමුද්‍රව්‍ය (KG), සැබෑ නිපදවූ තෙල් (L), පුනක්කු (by-product), අපතේ යෑම (loss KG) සහ processing cost සටහන් කර Real Yield % ගණනය කිරීම.
8. **Bottling Transfer (`08 Bottling`)**: Bulk tank එකෙන් බෝතල් SKU වෙත තෙල් මාරු කිරීම (මුළු තෙල් ප්‍රමාණය වෙනස් නොවී Bulk අඩු වී Packed වැඩි වේ).
9. **Products & Code 128 (`09 Products & Prices`, `21 Product Creation`)**: නව බෝතල් ප්‍රමාණ (SKUs) සහ Code 128 barcodes නිර්මාණය, label stickers print කිරීම සහ මිල වෙනස්වීම් ඉතිහාසය (`priceHistory`).
10. **Sales History, Returns & Cancellations (`10 Sales History`, `23 Returns & Refunds`)**: බිල්පත් සෙවීම, receipt reprint, partial/full bottle returns, සහ Admin/Manager සඳහා හේතුව සමඟ Sale Void/Cancel කිරීම.
11. **Suppliers & Payables (`11 Suppliers`)**: සැපයුම්කරුවන් ලියාපදිංචිය, Credit ගනුදෙනු ශේෂය සහ payable payments සටහන් කිරීම.
12. **Expenses (`12 Expenses`)**: විදුලිය, ජලය, ප්‍රවාහනය, යන්ත්‍ර අලුත්වැඩියා, ඉන්ධන, බෝතල් මිලදී ගැනීම්, ඇසුරුම් සහ අභිරුචි categories (Inventory cost වියදම් නැවත P&L වෙතින් අඩු නොවේ).
13. **Staff & Payroll (`13 Staff & Payroll`)**: මාසික වැටුප්, දෛනික වැටුප්, Overtime, Allowances, Salary Advances සහ Advance Settlement වෙන වෙනම සටහන් කිරීම.
14. **Monthly Profit & Loss (`14 Profit & Loss`)**: COGS (විකුණූ තෙල් වලට අදාළ නිෂ්පාදන වියදම පමණක්) මත පදනම්ව Gross Profit, Operating Expenses, Employee Salaries සහ Net Profit ගණනය + Visual Chart + CSV export.
15. **Cash Register (`15 Cash Register`)**: Opening float, cash sales, cash refunds, cancellations, cash purchases, supplier payments, expenses, payroll net cash සහ physical counted cash variance (shift reconciliation).
16. **Reports & Audit Controls (`16 Reports`)**: Daily/Weekly/Monthly විකුණුම්, බෝතල් ප්‍රමාණ, මිලදී ගැනීම්, production yield, stock ledger, expenses, payroll, cash reconciliation, සහ immutable audit logs (PDF/Excel CSV BOM export).
17. **Settings, Offline Queue & Backups (`17 Settings`)**: Hardware/printer settings, offline mode simulation + `syncOutbox`, JSON Backup Export/Restore, සහ automated recovery tests.

---

## 2. ක්‍රියාත්මක කළ Security Protections

| අංශය | ක්‍රියාත්මක කළ ආරක්ෂාව | විස්තරය / File |
|---|---|---|
| **Authentication & RBAC** | 4-Role RBAC + Route Guard | `Admin`, `Manager`, `Cashier`, `Staff` ලෙස බලතල වෙන් කර [rbac.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/lib/rbac.ts), [App.tsx](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/App.tsx) සහ [millStore.tsx](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/store/millStore.tsx) මගින් අනවසර පිවිසුම් අවහිර කිරීම. Login නොවී Admin/Cashier මාරු කළ හැකිව තිබූ TopBar toggle එක ඉවත් කර ඇත. |
| **Session Lifecycle** | 8h Max + 15m Idle Lock | පැය 8ක shift සීමාව සහ මිනිත්තු 15ක inactivity lock ([authService.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/lib/authService.ts)). |
| **Input & XSS Defense** | Centralized Validation & Sanitization | Angle brackets (`< >`), control characters ඉවත් කිරීම, length limits, numeric/date/barcode/phone පරීක්ෂාව ([validation.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/lib/validation.ts)). |
| **CSV Formula Injection Guard** | Excel Formula Neutralization | CSV export වල `=`, `+`, `-`, `@`, tab සමඟ ආරම්භ වන අගයන් `sanitizeCsvCell()` මගින් ආරක්ෂා කිරීම ([ReportsScreen.tsx](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/features/reports/ReportsScreen.tsx), [ProfitLossScreen.tsx](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/features/finance/ProfitLossScreen.tsx)). |
| **JSON Backup Restore Security** | Prototype Pollution & 2 MB Cap | `.json` extension හා 2 MB සීමාව, `__proto__`/`constructor`/`prototype` ඉවත් කිරීම සහ negative stock reject කිරීම ([backupRecovery.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/lib/backupRecovery.ts)). |
| **Duplicate Request Protection** | `postingRef` + `clientTxnId` | Double-click වලින් එකම බිල/ගෙවීම දෙවරක් save වීම වැළැක්වීම (වෙනස් නිවැරදි ගනුදෙනු අවහිර නොකර). |
| **Rate Limit & Headers** | UX Throttle + Security Headers + Backend SQL/Edge | Login UX 5-attempt cooldown; Vite preview & Electron production CSP, `sandbox: true`, `X-Frame-Options: DENY`; server-side `check_rate_limit()` + Edge Function සූදානම් කිරීම ([002_security_hardening.sql](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/supabase/migrations/002_security_hardening.sql), [rate-limited-api/index.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/supabase/functions/rate-limited-api/index.ts)). |
| **Safe Error & Secret Redaction** | Secret Masking & Safe Errors | `ErrorBoundary` හි system errors සැඟවීම; logs තුළ password, PIN, JWT token `[REDACTED]` කිරීම ([monitoring.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/lib/monitoring.ts)). |

---

## 3. Data Integrity & Business Logic Protections

1. **Zero Float Drift (Fixed-Point Arithmetic)**: [accounting.ts](file:///d:/Oil%20Mill%20POS%20%26%20Operation%20System/src/lib/accounting.ts) මගින් බර ග්‍රෑම් (`× 1000`), පරිමාව මිලිලීටර් (`× 1000`), සහ මුදල් ශත (`× 100`) ලෙස ගණනය කරයි (`100.3 - 5.1 = 95.2 kg`).
2. **Negative Stock & Conservation Guards**: Sales, Production, Bottling, Stock Adjustments සහ Purchase Void යන සෑම අවස්ථාවකදීම තොගය ඍණ වීම හෝ `byProduct + loss > consumed` වැනි අසම්භාව්‍ය දත්ත atomic ලෙස ප්‍රතික්ෂේප කරයි.
3. **Discount-Aware Pro-Rata Returns**: Discount දුන් බිලක් return කරන විට customer ඇත්තටම ගෙවූ මුදලට වඩා වැඩියෙන් refund වීම වළක්වයි.
4. **Non-Destructive Cancellations (`Void`)**: පැරණි බිල්පත් delete නොකර `"Cancelled"` ලෙස සලකුණු කර inventory, cash drawer සහ supplier balances reverse කරයි (`Admin`/`Manager` පමණි).
5. **Cross-Module & P&L Accuracy**: Cancelled/Returned බිල්පත් P&L සහ Reports වලින් නිවැරදිව අඩු කරයි; පැරණි බිල්පත් මිල වෙනස්කම් වලින් ආරක්ෂිතයි.
6. **Structured Audit Trail**: `txnId`, `txnType`, `previousValues`, `updatedValues`, `user`, `timestamp`, `reason` සටහන් වේ.

---

## 4. පරීක්ෂණ ප්‍රතිඵල (Verification Summary)

- **`npm.cmd test`** (`tests/security.test.ts` + `tests/integrity.test.ts`): **17 / 17 සමත් (0 failed, 0 skipped)**
- **`npm.cmd run build`** (`tsc -b && vite build`): **සමත් (exit code 0)**
- *සටහන:* Chrome remote debugging සම්බන්ධ නොවූ බැවින් සජීවී browser E2E click test එකක් සිදු නොවූ අතර, Electron/SQLite driver IPC සහ Supabase live credentials තවම connect කර නැත.

---

## 5. FINAL VERDICT: Supabase නැතුව Production එකට දාන්න හොඳ level එකේ තියෙනවද?

### කෙටි පිළිතුර: **තවමත් සම්පූර්ණ Commercial / Multi-PC Production එකකට Supabase (හෝ Local Database Backend එකක්) නැතුව දාන්න නිර්දේශ නොකරයි!**

නමුත් ඔබ එය භාවිතා කරන ආකාරය අනුව තත්ත්වය දෙයාකාරයකින් බැලිය යුතුය:

#### ❌ 1. සැබෑ Business Production / Multi-PC / Daily Financial Records සඳහා: **සුදුසු නැත (Backend අවශ්‍යයි)**
හේතු:
1. **දත්ත ගබඩා වන්නේ Browser `localStorage` තුළ පමණි:** දැනට backend database එකක් (Supabase හෝ wired SQLite) ක්‍රියාත්මක නොවන නිසා සියලුම බිල්පත්, stock, සහ ගිණුම් දත්ත තැන්පත් වන්නේ Chrome/Edge browser එකේ `localStorage` මතයි. Browser history/cache clear කළොත්, Windows format කළොත්, හෝ Incognito මගින් open කළොත් **සියලුම ව්‍යාපාරික දත්ත සම්පූර්ණයෙන්ම මැකී යයි**.
2. **බහු පරිගණක (Multi-Device) Sync නැත:** Cashier PC එකේ දමන බිල්පත් Manager හෝ Owner ගේ PC/Phone එකට ස්වයංක්‍රීයව sync නොවේ (`syncOutbox` ක්‍රියාත්මක වන්නේ Supabase සම්බන්ධ කළ විට පමණි).
3. **සැබෑ Authentication හා Database Security ක්‍රියාත්මක නැත:** Supabase `.env` නැති විට පද්ධතිය ක්‍රියාත්මක වන්නේ **Demo Mode (`PIN: 1234`)** යටතේය. තාක්ෂණික දැනුමක් ඇති කෙනෙකුට browser DevTools මගින් `localStorage` දත්ත හෝ role අගයන් වෙනස් කළ හැකිය. (PostgreSQL RLS policies, real passwords, සහ server-side rate limiting ක්‍රියාත්මක වීමට Supabase අවශ්‍ය වේ).
4. **Electron Desktop SQLite:** `electron/sqliteSchema.sql` හි SQLite schema එක සූදානම් කර ඇතත්, `electron/main.ts` හි සැබෑ SQLite database file I/O driver (`better-sqlite3` ආදිය) තවම wire කර නැත.

#### ⚠️ 2. තනි පරිගණකයක Pilot Run / Testing / Training සඳහා: **සීමිතව භාවිතා කළ හැක (දැඩි කොන්දේසි සහිතව)**
- ඔබට දැනටමත් තනි පරිගණකයක (විශ්වාසවන්ත Cashier කෙනෙකු සමඟ) system එක අත්හදා බැලීමට (Pilot/Trial) අවශ්‍ය නම්:
  - ගණනය කිරීම්, POS billing, Coconut purchasing, Oil stock balance, P&L, CSV/PDF reports, Receipt printing, සහ Double-submit/Negative stock ආරක්ෂාව **ඉහළ මට්ටමකින් (17/17 tests passed)** වැඩ කරයි.
  - **අනිවාර්ය කොන්දේසිය:** සෑම දිනකම සවස **Settings → Export Backup JSON** click කර backup file එක USB/Google Drive හි save කර තබා ගත යුතු අතර, Browser site data/cookies කිසිවිටෙක clear නොකළ යුතුය.

---

### නිර්දේශිත ඊළඟ පියවර (Production Ready වීමට)

1. නොමිලේ ලැබෙන **Supabase** project එකක් සාදා, අපි දැනටමත් හදා ඇති `supabase/migrations/001_initial_schema.sql`, `002_security_hardening.sql`, සහ `003_data_integrity.sql` files එහි run කරන්න.
2. `supabase/functions/rate-limited-api/index.ts` deploy කර `.env` වෙත `VITE_SUPABASE_URL` සහ `VITE_SUPABASE_ANON_KEY` එක් කරන්න.
3. POS Store actions live Supabase RPCs වලට wire කළ පසු, **Cloud Backups + Real Passwords + Multi-PC Sync + Database ACID Locks** සමඟ 100% Commercial Production Ready මට්ටමට පත්වේ.
