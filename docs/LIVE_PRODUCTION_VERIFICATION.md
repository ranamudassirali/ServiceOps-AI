# Live production verification (November 29, 2026)

**Scope:** Operator-recorded results from the public Vercel deployment. This document does **not** imply that every check was re-run at documentation time; automated test counts refer to the **last local verification** before this snapshot unless a new run is explicitly recorded below.

| Resource | URL |
|----------|-----|
| Production | https://service-ops-ai.vercel.app/ |
| Public repository | https://github.com/dev-mudassir-ali/ServiceOps-AI |

**Policy:** No API keys, service role tokens, or LiteLLM credentials appear in this file.

**Production execution:** The public deployment uses **live** LiteLLM (`LLM_EXECUTION_MODE=live`, `LLM_LIVE_ENABLED=true`) with database budget controls. Mock mode is for local development and tests only.

---

## 1. Automated verification (local, pre-documentation)

Last recorded automated suite (not re-run during Phase 8.7 documentation edit):

| Check | Result |
|-------|--------|
| `npm run test` | **162 passed**, **3 skipped**, **0 failed** |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass (**3** unused-variable warnings) |
| `npm run build` | Pass |

Skipped tests are typically integration suites gated on environment or RPC probes — see [TESTING.md](./TESTING.md).

**Not claimed:** Full concurrency stress coverage, exhaustive transactional rollback proofs, or a fresh test re-run on the date of this doc unless operator records one in §6.

---

## 2. Live workflow — Booking (Workflow A)

| Field | Value |
|-------|-------|
| Workflow run ID | `9053f6ee-5822-499e-a8df-ff27b2ba06c4` |
| Execution mode | **Live** (LiteLLM gateway) |
| Scenario | AC diagnostic booking (catalogue service **AC_DIAG**, quoted **$89**) |

### Agent models (observed)

| Role | Model |
|------|-------|
| Planner | `claude-sonnet-5-5` |
| Customer Intake | `claude-haiku` |
| Triage | `claude-haiku` |
| Supervisor | `claude-sonnet-5-5` |

Agent **roles** map to orchestration steps; they are not necessarily separate OS processes or always-on services.

### Tool evidence

- **21** recorded **business tool execution** attempts in the workflow timeline (`tool_executions` audit)
- **18** successful
- **3** failed, followed by successful retries/alternate calls
- Some attempts originate from the **orchestrator** calling deterministic registry tools; agent allowlists cover others — not every row implies a direct LLM tool invocation

### Human gate and persistence

- Workflow reached **awaiting_confirmation** with an explicit **customer confirmation** step
- **`confirm_workflow_booking`** RPC committed appointment + related rows in one transaction
- **Simulated notification** queued (outbox row — no real SMS/email)

### Cost (this workflow)

| Metric | USD (approx.) |
|--------|----------------|
| Observed provider cost (gateway) | **$0.0484025** |
| Internal settled workflow cost (app ledger) | included in global totals below |

---

## 3. Live workflow — Recovery (Workflow B)

| Field | Value |
|-------|-------|
| Workflow run ID | `705fedd3-e2b2-487f-a728-e8f9d75d5473` |
| Execution mode | **Live** |
| Preset | Marcus Rivera unavailable |

### Agent models (observed)

| Role | Model |
|------|-------|
| Impact analysis | `claude-haiku` |
| Recovery planner | `claude-sonnet-5-5` |
| Recovery supervisor | `claude-sonnet-5-5` |

### Strategy and outcomes

- **Three** recovery strategies evaluated deterministically; **Customer First** selected for application
- **9** appointments affected, **7** recovered, **2** unresolved (**77.8%** recovery rate by count)
- **$1,181** original **scheduled service value** at risk (catalogue prices — **not collected revenue**)
- **$783** preserved, **$398** remaining exposure → **66.3%** value preservation
- **0** average lateness (minutes) in computed metrics
- Reassignments: **6** same-time, **1** moved earlier
- **3** successful recorded tool operations in timeline (deterministic tools + allowlisted agent tools)

### Human gate and persistence

- **Manager approval** recorded before apply
- **`apply_recovery_plan_transactional`** RPC applied plan atomically (schedule locks, idempotency keys)
- **Business Impact** API metrics for this run matched proposed vs applied summaries

### Cost (this workflow)

| Metric | USD (approx.) |
|--------|----------------|
| Observed provider cost (gateway) | **$0.0033181** |

---

## 4. Aggregate LLM spend (verification snapshot)

| Item | USD (approx.) |
|------|----------------|
| Four initial gateway connectivity / pricing tests | (included in total below) |
| Booking workflow (§2) | $0.0484025 |
| Recovery workflow (§3) | $0.0033181 |
| **Total observed provider spend** | **$0.0533849** |
| **Internal settled workflow cost (ledger)** | **$0.064639** |

At the verification snapshot: **no outstanding reservations** and **no uncertain charges** on the global budget row (operator SQL check).

---

## 5. Limitations and honest scope

| Topic | Disclosure |
|-------|------------|
| Notifications | **Simulated** — rows in `notifications`; no carrier integration |
| Data | **Synthetic** Texas Comfort HVAC seed only |
| Unresolved recovery | **2** appointments remained unresolved in the live recovery run |
| Customer timing consent | **Remaining product consideration** — reschedules do not capture explicit per-customer timing consent beyond manager approval gate |
| Revenue language | **Scheduled catalogue value** ≠ cash collected |
| Tool attribution | Orchestrator calls deterministic tools directly; LLM agents use **allowlists** only |
| Session isolation | Workflow run IDs are **demo-session scoped** — unrelated visitors cannot load another judge’s run in Mission Control / Business Impact |
| Concurrency / rollback | Production hardening and integration probes exist; **complete** concurrency and rollback verification is **not** claimed here |
| Live re-runs | Phase 8.7 documentation edits did **not** execute new live workflows (budget preservation) |

---

## 6. How judges reproduce evidence (same browser session)

1. Open https://service-ops-ai.vercel.app/ → **Overview** → initialize demo session (init key if production requires it).
2. Run booking + recovery in that session; copy **new** run IDs from Mission Control.
3. Historical IDs in §2–§3 are **examples** from the operator’s session — use your own IDs unless you are reviewing exported logs.

For step-by-step UI flow, see [README.md](../README.md#judge-demo-walkthrough).

---

## 7. Documentation change log

| Date | Change |
|------|--------|
| 2026-11-29 | Initial publication (Phase 8.7) — verified metrics from operator live smoke |