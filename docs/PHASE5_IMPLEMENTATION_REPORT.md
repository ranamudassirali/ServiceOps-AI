# Phase 5 — Autonomous Service Recovery Engine

## Summary

Phase 5 delivers Workflow B: disruption intake, grounded impact analysis, three competing recovery strategies, Recovery Planner recommendation, deterministic Supervisor validation, manager approval, and transactional recovery application via PostgreSQL RPC.

## Architecture

```mermaid
flowchart LR
  subgraph intake [Intake]
    D[Disruption form]
    M[Marcus preset]
  end
  subgraph orchestration [Orchestration]
    I[Impact tools]
    S[Strategy generator]
    P[Recovery planner LLM]
    V[Supervisor validate]
  end
  subgraph gates [Gates]
    A[Manager approval]
    R[apply_recovery_plan_transactional RPC]
  end
  D --> I
  M --> I
  I --> S
  S --> P
  P --> V
  V --> A
  A --> R
```

## Agents and models

| Agent | Model | Role |
|-------|-------|------|
| Impact analysis | Haiku (fast) | Summarize grounded risk counts only |
| Recovery planner | Sonnet (reasoning) | Compare strategy metrics, recommend id |
| Recovery supervisor | Sonnet (reasoning) | Narrate deterministic validation outcome |

Deterministic scheduling constraints remain authoritative; LLM outputs are Zod-validated in `src/lib/agents/recovery-schemas.ts`.

## Database

- Migrations: `20251128100006_phase5_transactional_recovery.sql` (base), `20251128100007_phase5_recovery_rpc_hardening.sql` (**required** for atomic apply)
- RPC: `apply_recovery_plan_transactional`
- Recovery notifications use `related_entity_type = appointment_recovery` (coexists with booking confirmation index)

### Manual migration

```bash
# 006 must already be applied; apply 007 hardening next (do not re-apply 006).
psql "$DATABASE_URL" -f supabase/migrations/20251128100007_phase5_recovery_rpc_hardening.sql
```

Hardening highlights (007):

- **Validate-then-mutate** — no appointment/notification updates during validation; nested `BEGIN … EXCEPTION … END` subtransaction rolls back all mutation-phase writes on failure (no explicit `SAVEPOINT` — unsupported in PL/pgSQL).
- **Pre-deploy security** — remove the `plan_json.__integrationMutFailAfterFirst` branch from `apply_recovery_plan_transactional` before production (integration mutation rollback probe only).
- **Lock order** — replacement technicians `FOR UPDATE` in UUID order, then appointments in UUID order.
- **Authorization** — `workflow_run_id` match, supervisor `accept`, baseline affected-set checks, duplicate appointment rejection.
- **Notifications** — `recovery_reschedule` + `metadata_json.recoveryExecutionKey` (`plan/idempotency/appointment`) for per-execution idempotency; later recoveries on same appointment allowed with new keys.

## API routes

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/recovery/technicians` | Eligible technicians |
| POST | `/api/recovery/disruptions` | Report disruption |
| POST | `/api/recovery/disruptions/marcus-preset` | Judge demo preset |
| POST | `/api/recovery/analyze` | Start recovery workflow |
| GET | `/api/recovery/workflows/[runId]` | State + timeline evidence |
| POST | `/api/recovery/workflows/[runId]/approve` | Approve & apply |
| POST | `/api/recovery/workflows/[runId]/reject` | Reject plan |
| GET | `/api/recovery/impact` | Business impact metrics |

## End-to-end verification (mock LLM)

1. Initialize demo session from overview.
2. Open **Recovery Center** → **One-click: Marcus Rivera**.
3. **Start recovery analysis** — note affected count is derived from session appointments (not hardcoded).
4. Compare three strategies; note convergence badge if applicable.
5. **Approve & apply** (requires migration applied).
6. Open **Dispatch Board** — verify reassigned technicians/times.
7. Open **Mission Control** — paste workflow run id; inspect agent steps and tool executions.
8. Open **Business Impact** — load workflow run id for metrics.

## Live LLM verification

Requires explicit approval: set `LLM_EXECUTION_MODE=live`, `LLM_LIVE_ENABLED=true`, run a single recovery analysis, then disable live again to preserve gateway budget.

## Tests

- Unit: `tests/unit/recovery-strategies.test.ts`, existing `recovery.test.ts`
- Integration: `tests/integration/recovery.integration.test.ts` (RPC-gated; logs pending DB when migration not applied)

## Performance note

Candidate generation uses one `loadSchedulingSnapshot` per analysis pass plus bounded slot offsets (no per-slot sequential DB round-trips). Measure locally with `tests/integration/scheduling-performance.integration.test.ts` patterns and recovery workflow timing in dev.

## Known blockers

- Transactional apply tests skip when `apply_recovery_plan_transactional` is not deployed (probe returns `not_deployed`).
- Unique index `idx_disruptions_active_technician_session` requires only one active disruption per technician per session (by design).