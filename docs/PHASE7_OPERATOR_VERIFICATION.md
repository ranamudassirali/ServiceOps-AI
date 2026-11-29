# Phase 7 — Operator verification (single Supabase project)

Use **one** Supabase project. Protect the judging ledger (`budget_key = global`) and existing demo data.

## 1. Apply migrations (manual, dependency-safe order)

Open **Supabase → SQL Editor**. Use the **full** fifteen-step sequence in [DATABASE.md](./DATABASE.md#migrations-dependency-safe-order) (Phases 2–7). If Phase 2–6 are already applied, run only the Phase 7 rows (steps 9–15) in order — do not skip or reset the database.

**Not in production order:** everything under `supabase/test-fixtures/` (optional).

After apply:

```sql
SELECT public.preflight_phase7_session_integrity();
```

Expect `INTEGRITY_OK` (resolve any violations before enabling live).

## 2. Configure judging budget (global only)

Use service role **once** for the real cap (not in automated tests):

```sql
SELECT public.configure_llm_global_budget(
  <ceiling_micro_usd>,
  <prior_spent_micro_usd>,
  false  -- keep live off until deliberate smoke
);
```

Never run integration tests that call `configure_llm_global_budget` on this project.

## 3. Local verification

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Optional ledger regression (same project, **isolated budget row only**):

```env
PHASE7_SECURITY_TESTS_ENABLED=true
```

Uses `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` only. Tests call:

- `configure_llm_integration_test_budget`
- `reset_llm_integration_test_ledger`
- `authorize_llm_provider_request` with `p_budget_key = 'phase7_integration_test'`

The **`global`** row is not configured or settled by these tests.

## 4. What stays protected

| Asset | Protection |
|-------|------------|
| Judging budget | `configure_llm_global_budget` not used in tests; test ledger uses `phase7_integration_test` |
| Demo sessions | Tests create new sessions via existing helpers; no mass delete |
| Appointments / workflows | Security tests avoid recovery apply / booking confirm except existing integration suites (synthetic sessions) |

## 5. Tests intentionally blocked without migrations

| Condition | Behavior |
|-----------|----------|
| Phase 7 SQL not applied | `phase7-llm-controls` substantive cases **skipped** |
| `PHASE7_SECURITY_TESTS_ENABLED` not `true` | Ledger regression **skipped** (documented BLOCKED case) |
| `000016` not applied when enabled | Ledger tests **skipped** (BLOCKED: migrations) |

## 6. Concurrent / fencing tests

Full concurrent transaction coverage requires migrations **000011–000015** and dedicated synthetic sessions. After apply, re-run the full integration suite; workflow tests use real lease RPCs when available.

On a **new** project, keep `LLM_LIVE_ENABLED=false` and `LLM_EXECUTION_MODE=mock` until migrations, budget SQL, and an approved live smoke pass. The **hackathon judging deployment** has completed that gate and runs **live** (see [LIVE_PRODUCTION_VERIFICATION.md](./LIVE_PRODUCTION_VERIFICATION.md)).

## 7. Read-only post-apply verification (SQL Editor)

**Function signatures (expect single overloads after 000016):**

```sql
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'authorize_llm_provider_request',
    'settle_llm_provider_request',
    'mark_llm_provider_request_uncertain',
    'reconcile_llm_provider_request_uncertain',
    'persist_workflow_run_state',
    'configure_llm_integration_test_budget',
    'reset_llm_integration_test_ledger'
  )
ORDER BY 1, 2;
```

**Effective execute privileges (service_role only):**

```sql
SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name IN (
    'authorize_llm_provider_request',
    'settle_llm_provider_request',
    'mark_llm_provider_request_uncertain',
    'reconcile_llm_provider_request_uncertain',
    'configure_llm_integration_test_budget',
    'reset_llm_integration_test_ledger',
    'persist_workflow_run_state',
    'supersede_stale_recovery_workflows'
  )
ORDER BY routine_name, grantee;
```

**Budget namespace rows (judging vs test):**

```sql
SELECT budget_key, configured, live_enabled, reserved_micro_usd, settled_micro_usd, uncertain_micro_usd
FROM public.llm_global_budget
WHERE budget_key IN ('global', 'phase7_integration_test')
ORDER BY budget_key;
```