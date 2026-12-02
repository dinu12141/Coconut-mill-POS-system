# 02 · Agentic SDLC Workflow & Phase Gates

This project follows a **6-Phase Agentic SDLC** designed so AI agents and human engineers share one deterministic source of truth from discovery through deployment.

---

## Lifecycle Flow

```text
[1. Discover] ──▶ [2. Specify] ──▶ [3. Design] ──▶ [4. Implement] ──▶ [5. Verify] ──▶ [6. Release]
  Inspect code      Update PRD      DESIGN.md +      AGENT.md +        npm.cmd test    Deploy + Runbook
  & constraints     & acceptance    SQL/Type types   SKILL.md rules    npm.cmd run     Backup + Monitor
                    criteria                                           build
```

---

## Phase-by-Phase Gate Definitions

| Phase | Primary Artifacts | Agent Responsibilities | Exit Gate |
|---|---|---|---|
| **1. Discover** | Codebase files, `README.md` | Inspect actual implementation, `package.json`, `types/system.ts`, and `supabase/migrations/` before proposing changes. Never assume stack details. | Dependencies, files, and edge cases identified. |
| **2. Specify** | `docs/sdlc/01_PRD.md` | Clarify business rules, validation bounds, stock/accounting invariants, and UI expectations with the stakeholder. | Clear acceptance criteria defined. |
| **3. Design** | `DESIGN.md`, `src/types/system.ts`, `supabase/migrations/` | Design pure state transitions, fixed-point formulas, RLS/RPC boundaries, and component reuse before writing UI code. | Types & data flow aligned across UI, Store, and SQL. |
| **4. Implement** | `src/`, `electron/`, `supabase/`, governed by `AGENT.md` & `SKILL.md` | Apply minimal, modular edits; reuse `accounting.ts`, `validation.ts`, and `ReceiptSheet.tsx`; enforce `clientTxnId` & audit diffs. | All edits complete with documentation synced. |
| **5. Verify** | `tests/security.test.ts`, `tests/integrity.test.ts`, `docs/sdlc/03_TEST_PLAN_AND_QA.md` | Add or update unit tests for every security/domain rule; run `npm.cmd test` and `npm.cmd run build`; verify UI visually when browser tooling is active. | `0` failed/skipped tests & clean `tsc -b && vite build`. |
| **6. Release & Operate** | `docs/sdlc/04_DEPLOYMENT_AND_RUNBOOK.md`, `docs/sdlc/05_CHANGELOG.md` | Record changes in changelog, run backup recovery verification, deploy static/Electron/Supabase targets cleanly. | Production checks & backups verified. |

---

## Agent Collaboration Rules

- **Single Source of Truth**: Keep `README.md`, `DESIGN.md`, `AGENT.md`, `SKILL.md`, and `docs/SECURITY_ARCHITECTURE.md` aligned whenever interfaces or security boundaries evolve.
- **No Unverified Claims**: Report only file paths, symbols, and test/build counts directly observed after the final edit.
- **Honest Backend Boundary**: Clearly distinguish client-side UX controls (demo local auth, local rate cooldown, `localStorage` persistence) from server-enforced controls (`Supabase Auth`, PostgreSQL `CHECK` constraints, `FOR UPDATE` RPCs, and `check_rate_limit()`).
