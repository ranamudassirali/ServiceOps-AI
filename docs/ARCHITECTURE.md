# Architecture

## Principles

- **Vercel-first:** Next.js App Router, server route handlers, no separate backend process.
- **Simple orchestration:** Custom TypeScript workflow runner (no LangGraph/Docker/Redis in v1).
- **Deterministic tools:** Pricing, scheduling, DB writes in typed TypeScript with Zod validation.
- **LLM for judgment:** Planning, classification, supervisor review via LiteLLM gateway.
- **Evidence in UI:** Show decision summaries and tool traces; never expose chain-of-thought.

## High-level diagram

```
Browser (Service Desk / Mission Control)
    ↓
Route handlers (/api/workflows/*, /api/demo/*)
    ↓
Booking orchestrator (src/lib/workflows/booking-preparation.ts)
    ↓
Agent tool loop (src/lib/llm/tool-loop.ts)
    → LiteLLM provider (mock | live)
    → Tool bridge (allowlists + Zod + registry)
    ↓
Supabase PostgreSQL (workflow_runs, agent_steps, tool_executions)
```

## Repository layout

```
src/lib/agents/       Agent schemas, allowlists, definitions, tool bridge
src/lib/llm/          Provider abstraction, budget, rate limits, tool loop
src/lib/workflows/    Booking preparation state machine
src/lib/tools/        Deterministic business tools + registry (Phase 2)
src/lib/db/           Supabase access (server-only)
src/lib/security/     Demo session cookie isolation
```

## Model usage

| Agent | Model |
|-------|--------|
| Planner, Supervisor | `claude-sonnet-5-5` (LITELLM_REASONING_MODEL) |
| Intake, Triage | `claude-haiku` (LITELLM_FAST_MODEL) |

## LLM execution modes

| Mode | When | Behavior |
|------|------|----------|
| `mock` | Default (`LLM_EXECUTION_MODE=mock`) | Deterministic fixtures in `mock-provider.ts`, labeled `simulated` in UI |
| `live` | `LLM_EXECUTION_MODE=live` + `LLM_LIVE_ENABLED=true` + `LITELLM_API_KEY` | OpenAI-compatible chat completions + tools via SSI gateway |

Live failures **never** silently fall back to mock.

## Booking preparation flow

```
Customer request
  → deterministic safety precheck
  → Planner
  → Intake (+ tools)
  → clarification branch if needed
  → Triage (+ tools)
  → orchestrator proposal assembly (deterministic tools)
  → Supervisor (+ validation tools)
  → bounded replan (max 2)
  → awaiting_confirmation | escalated | failed
```

Phase 4+ books via **`confirm_workflow_booking`** RPC after customer confirmation (no LLM on confirm).

## Budget and rate limits

- Max **10** provider requests per workflow (`src/lib/llm/budget.ts`)
- Max **2** replan attempts
- Max **50** global provider events per minute (`provider_rate_events` table)
- Max **2000** characters customer request
- Max **6** tool iterations per agent step

## Phase 3 API routes

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/workflows/booking/prepare` | Start booking preparation |
| GET | `/api/workflows/[runId]` | Workflow status + proposal |
| GET | `/api/workflows/[runId]/timeline` | Agent steps + tool executions |
| POST | `/api/workflows/[runId]/continue` | Continue after clarification |

Session authorization is **cookie-only** (`serviceops_demo_session`).

## Migrations

Apply `supabase/migrations/20251127100003_phase3_workflow_statuses.sql` for extended workflow statuses and rate-limit table.

## Phase 2 (unchanged)

Supabase schema, demo sessions, deterministic tools, RLS, Texas Comfort seed.

## Known debt

- Legacy TS helpers may still exist for tests; production path uses **`confirm_workflow_booking`** and **`apply_recovery_plan_transactional`** RPCs.
- Long synchronous workflow routes — duration bounded by Vercel plan, Fluid Compute, and optional per-route `maxDuration` (not configured in-repo by default).