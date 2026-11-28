# Phase 7.4 — Verification on single Supabase project

See **`docs/PHASE7_OPERATOR_VERIFICATION.md`** for exact manual migration steps.

**Test isolation without a second project:** migration `000016` adds budget row `phase7_integration_test`, `configure_llm_integration_test_budget`, and `reset_llm_integration_test_ledger`. Security regression uses `PHASE7_SECURITY_TESTS_ENABLED=true` with the same `SUPABASE_URL`; **never** calls `configure_llm_global_budget` in tests.

Latest local run: **154 passed**, **7 skipped** (Phase 7 SQL not on remote + ledger tests opt-in), **0 failed**, **0 blocked failures**.

---

# Phase 7.3 — Targeted Security Corrections Report

**Verdict:** Confirmed defects 1–7 addressed in-repo. **Deployment readiness = conditional** until migrations `20251128100009`–`20251128100015` are applied on Supabase (manual). **Security budget tests require a disposable database** (`SUPABASE_SECURITY_TEST_URL`).

## Production migration order

| # | File |
|---|------|
| 1 | `20251128100009_phase7_global_llm_controls.sql` |
| 2 | `20251128100010_phase7_recovery_production_hardening.sql` |
| 3 | `20251128100011_phase7_workflow_leases_budget_fix.sql` |
| 4 | `20251128100012_phase7_session_integrity.sql` |
| 5 | `20251128100014_phase7_schedule_locks.sql` |
| 6 | `20251128100015_phase7_atomic_workflow_persistence.sql` |

Test fixtures: `supabase/test-fixtures/` (optional, not in production order).

## 1. Duplicate provider authorization (fixed)

- Only **newly inserted** reservations return `ok: true`, `code: AUTHORIZED`.
- Existing `request_id` or scope in `reserved` state returns `ok: false`, `AUTHORIZATION_IN_FLIGHT` (no second dispatch).
- Replays re-check `live_enabled` and parameter equality (`model_id`, `reserved_micro_usd`).
- TypeScript rejects all non-`AUTHORIZED` success shapes.

## 2. Atomic workflow persistence (fixed)

- `persist_workflow_run_state` RPC: lease validation + `workflow_runs` update in **one transaction**.
- `supersede_stale_recovery_workflows`: actor lease owner required; no stale-worker fence on superseded rows.
- Leased orchestration: `LEASE_REQUIRED` if `executionLease` missing when mode is `leased`.
- Transactional booking confirmation uses **`unleased`** persistence via the same RPC.

## 3. Monotonic fencing (fixed)

- New lease rows use `MAX(fencing_generation) + 1` per session/run (not reset to `1` on takeover).
- Renew increments generation; persist validates **owner token** and generation.

## 4. Isolated security tests (fixed)

- `phase7-sql-regression.integration.test.ts` runs **only** when `SUPABASE_SECURITY_TEST_URL` + `SUPABASE_SECURITY_TEST_SERVICE_ROLE_KEY` are set.
- Without isolation: single **BLOCKED** test throws (not silent skip).
- No `configure_llm_global_budget` on normal `SUPABASE_URL` credentials in security suite.
- Rate-limit test: limit 2 → third request rejected.
- Tests clean up with `mark_llm_provider_request_uncertain` / `live_enabled: false` on **isolated** DB only.

## 5. Schedule lock ordering (fixed)

- `pg_advisory_xact_lock(serviceops_schedule:session)` acquired **before** workflow/technician row locks in booking (`000014`) and recovery apply (`000010`).
- Row triggers retained for direct appointment/disruption mutations.

## 6. Budget cost provenance (fixed)

- `p_provider_reported`: **provider monetary cost only**.
- `p_calculated_from_verified_pricing`: token-derived costs from verified env pricing (settled, `calculated_verified_cost_micro_usd`).
- Estimated usage → uncertain path (conservative reservation).
- Settlement/release: TypeScript inspects RPC payload `ok` field.
- `configure_llm_global_budget`: ceiling check uses **proposed** `prior_spent`; `live_enabled: false` allowed when overcommitted (emergency disable).

## 7. Verification (local)

| Command | Result |
|---------|--------|
| `npm run typecheck` | Run with tests below |
| `npm run lint` | Run with tests below |
| `npm run test` | See counts below |
| `npm run build` | Run with tests below |

### Test counts (local run, 2026-11-28)

| Result | Count |
|--------|------:|
| **Passed** | 153 |
| **Failed (blocked)** | 1 (`phase7-sql-regression` — no `SUPABASE_SECURITY_TEST_URL`) |
| **Skipped** | 2 (`phase7-llm-controls` — Phase 7 SQL not on remote) |

- `typecheck`, `lint`, `build`: pass.
- Main Supabase integration suites pass **without** migration 000015 applied (dev uses `fencingGeneration: 0` → unleased persistence fallback).
- After applying **000015**, leased orchestration uses atomic `persist_workflow_run_state`; security regression requires isolated test DB.

### Real database tests executed in this pass

- **Main `SUPABASE_URL`:** existing booking/recovery/mission-control integration suites (no live LLM; no judging-budget mutation in security file).
- **Isolated security DB:** not executed in this environment (no `SUPABASE_SECURITY_TEST_URL` configured) — security regression tests report **BLOCKED**.

## Remaining operator steps

1. Apply migrations through **000015** on judging Supabase.
2. Provision disposable test project; set `SUPABASE_SECURITY_TEST_*` in CI/local only.
3. Re-run full `npm run test`.
4. Keep `LLM_LIVE_ENABLED=false` until deliberate smoke.

No live LiteLLM, no remote auto-apply, no public push, no Vercel deploy in this phase.