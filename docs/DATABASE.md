# Database (Supabase PostgreSQL)

**Status:** Phase 2 implemented (migrations + server tools). Apply SQL manually before first demo init.

## Data policy

- **Synthetic/demo data only** for hackathon demos.
- No SSI internal or real customer PII.
- Service role key **server-only**; never expose to the browser.

## Entities (implemented)

| Table | Purpose |
|-------|---------|
| `demo_sessions` | Opaque token + judge session metadata |
| `businesses` | Texas Comfort HVAC profile + service area JSON |
| `customers` | Synthetic customers (30 per seeded session) |
| `technicians` | 12 technicians, status incl. unavailable |
| `technician_skills` | Skill codes + certification level |
| `technician_shifts` | Local shift windows (America/Chicago) |
| `services` | Approved catalogue (prices in cents) |
| `business_policies` | Structured policy JSON |
| `service_requests` | Intake records (Phase 3 workflows) |
| `appointments` | Booked visits + GiST overlap constraint |
| `estimates` | Inspection-required jobs |
| `disruptions` | Technician unavailability |
| `recovery_plans` | Proposed/applied reassignment JSON |
| `approvals` | Human approval queue |
| `workflow_runs` | Workflow execution metadata (Phase 3) |
| `agent_steps` | Agent decision summaries (Phase 3) |
| `tool_executions` | Tool audit + idempotency |
| `notifications` | Simulated outbox (no real SMS/email) |

All operational tables include `demo_session_id` with FK to `demo_sessions`.

## Session isolation

- Server generates `session_token` and sets HTTP-only cookie `serviceops_demo_session`.
- Handlers resolve session from cookie only — **not** from client-supplied session IDs in bodies.
- Reset deletes rows scoped to the current session, then re-seeds.
- Child-row triggers enforce matching `demo_session_id` across FKs.

## Row-level security

RLS is **enabled** on all application tables with **no** anon/authenticated policies. The Next.js server uses the service role (bypasses RLS). Direct PostgREST access from the browser is denied by default.

## Booking & recovery transactions

- **Booking:** `createBooking` validates constraints, then inserts with `idempotency_key`; duplicate keys return the existing row. Overlaps are blocked by exclusion constraint `appointments_no_overlap_active`.
- **Recovery:** `generateRecoveryCandidates` writes a `recovery_plans` row; `applyRecoveryPlan` requires an `approvals` row with `status = approved` and re-validates conflicts before per-appointment updates.

## Migrations (dependency-safe order)

**Do not** rely on lexicographic filename sort alone. The grants file `20261127000002_service_role_grants.sql` uses a **2026** prefix and must be applied **immediately after** the initial schema — not skipped when following “through `20251128100016`” wording.

Run each file in **Supabase → SQL Editor** in this **exact** order (all paths under `supabase/migrations/`):

| Step | File |
|-----:|------|
| 1 | `20251127000001_initial_schema.sql` |
| 2 | `20261127000002_service_role_grants.sql` — `service_role` DML grants (no `anon` / `authenticated`) |
| 3 | `20251127100003_phase3_workflow_statuses.sql` |
| 4 | `20251127100004_phase4_transactional_booking.sql` |
| 5 | `20251127100005_phase4_booking_rpc_hardening.sql` |
| 6 | `20251128100006_phase5_transactional_recovery.sql` |
| 7 | `20251128100007_phase5_recovery_rpc_hardening.sql` |
| 8 | `20251128100008_phase5_recovery_error_classification.sql` |
| 9 | `20251128100009_phase7_global_llm_controls.sql` |
| 10 | `20251128100010_phase7_recovery_production_hardening.sql` |
| 11 | `20251128100011_phase7_workflow_leases_budget_fix.sql` |
| 12 | `20251128100012_phase7_session_integrity.sql` |
| 13 | `20251128100014_phase7_schedule_locks.sql` |
| 14 | `20251128100015_phase7_atomic_workflow_persistence.sql` |
| 15 | `20251128100016_phase7_integration_test_budget.sql` — production RPC signatures + isolated `phase7_integration_test` budget row (does not configure judging ledger) |

**Not for production install:** `supabase/test-fixtures/` (optional probes; see `supabase/test-fixtures/README.md`).

Post-apply (Phase 7):

```sql
SELECT public.preflight_phase7_session_integrity();
-- Expect INTEGRITY_OK
```

See `supabase/README.md` for SQL Editor workflow.

## Privileges

RLS is enabled on all application tables. API access uses the **service role** from the server only. After creating tables, you must apply the grants migration so `service_role` has `USAGE` on schema `public` and table-level DML grants (otherwise PostgREST returns permission denied).

## Monetary & time rules

- Prices stored as **integer cents**.
- Timestamps stored in **UTC**; business timezone `America/Chicago` on `businesses`.
- Appointment overlap prevention uses `tstzrange` + `btree_gist`.

## Phase 3 (implemented)

- Extended `workflow_runs.status` values: `awaiting_clarification`, `awaiting_confirmation`, `escalated`
- `provider_rate_events` for global LiteLLM rate limiting
- Migration: `supabase/migrations/20251127100003_phase3_workflow_statuses.sql`

## Phase 7 (implemented — apply migrations 000009–000012, 000014–000016)

Test-only SQL: `supabase/test-fixtures/` (not in production order).

- `llm_global_budget`, `llm_budget_reservations`, `provider_concurrency_leases` — micro-USD budget ledger
- `api_rate_buckets` — durable HTTP abuse limits
- `workflow_execution_leases` — per-session / per-disruption workflow concurrency
- Privileged RPCs: `authorize_llm_provider_request`, `settle_llm_provider_request`, `acquire_workflow_execution_lease`, `check_api_rate_limit`, `configure_llm_global_budget`
- Cross-session triggers on appointments, service_requests, disruptions, recovery_plans, notifications

Workflow runs populate `workflow_runs`, `agent_steps`, and `tool_executions` during booking preparation.