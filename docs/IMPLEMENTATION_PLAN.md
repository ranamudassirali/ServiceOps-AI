# Implementation Plan

## Phase 1 — Foundation ✅

- [x] Next.js App Router + TypeScript strict + Tailwind + Shadcn
- [x] Landing page + dashboard shell + nav placeholders
- [x] Env templates, docs, Cursor rules
- [x] Lint / typecheck / production build green
- [x] Public GitHub + Vercel deploy — https://github.com/dev-mudassir-ali/ServiceOps-AI · https://service-ops-ai.vercel.app/

## Phase 2 — Data & tools ✅ (current)

- [x] SQL migration (`demo_sessions` + 17 entity tables, RLS, overlap constraint)
- [x] Texas Comfort HVAC programmatic seed (init + session reset)
- [x] HTTP-only demo session cookie + server-side scope
- [x] Deterministic tools in `src/lib/tools/` + typed registry
- [x] Zod schemas in `src/lib/validation/`
- [x] Server-only Supabase client (build-safe without credentials)
- [x] Vitest unit tests; optional Supabase integration test
- [x] Remote Supabase project + migrations (incl. service_role grants; integration tests)

## Phase 3 — Orchestration & Workflow A ✅

- [x] LiteLLM provider (`mock` default, `live` with `LLM_LIVE_ENABLED`)
- [x] Planner / Intake / Triage / Supervisor agents + tool-calling loop
- [x] Booking preparation workflow (proposal only — not final booking)
- [x] Mission Control + Service Desk minimal UI
- [x] Persisted `workflow_runs`, `agent_steps`, `tool_executions`
- [x] Migration `20251127100003_phase3_workflow_statuses.sql`
- [ ] Live LiteLLM smoke test (requires explicit approval)
- [x] Final appointment mutation via `confirm_workflow_booking` RPC — **Phase 4**

## Phase 4 — Transactional booking ✅ (current)

- [x] SQL RPC `confirm_workflow_booking` (atomic appointment + notification + workflow complete)
- [x] `POST /api/workflows/[runId]/confirm` (no LLM on confirm)
- [x] Service Desk confirm / decline UI
- [x] Dispatch Board (database-backed)
- [x] Batched scheduling reads (`scheduling-snapshot`)
- [x] Integration tests (RPC-gated when migration not applied)
- [ ] Apply `20251127100004_phase4_transactional_booking.sql` to remote Supabase (manual)

## Phase 5 — Workflow B (Recovery) ✅ (current)

- [x] Recovery Center UI + disruption intake (Marcus preset)
- [x] Deterministic three-strategy candidate generation + batched snapshot reads
- [x] Impact / Recovery / Supervisor agents (mock default; live with approval)
- [x] Manager approval + `apply_recovery_plan_transactional` RPC
- [x] Mission Control timeline + Business Impact metrics API
- [ ] Apply `20251128100006_phase5_transactional_recovery.sql` to remote Supabase (manual)

## Phase 6 — Polish & submission ✅

- Business Impact metrics, How It Works for judges
- Demo session entry without signup

## Phase 7 — Production security & reliability (current)

- [x] Security audit doc (`docs/PHASE7_SECURITY_AUDIT.md`)
- [x] Global LLM budget ledger + atomic authorize/settle RPCs (`20251128100009`)
- [x] Recovery production hardening + remove integration failure injection (`20251128100010`)
- [x] API abuse limits, CSRF/origin checks, security headers
- [x] Phase 7.1 fail-closed controls, mutation guards, workflow leases (code)
- [x] Apply Phase 7 migrations on operator Supabase (dependency-safe order in `docs/DATABASE.md`; test fixtures optional)
- [x] Configure budget + live smoke — `docs/LIVE_PRODUCTION_VERIFICATION.md`
- [x] Vercel live env + README judge script (Phase 8.7)

## Phase 8 — Deployment & submission (current)

- [x] Deployment readiness review (`docs/PHASE8_IMPLEMENTATION_REPORT.md`)
- [x] Environment inventory and operator guide (`docs/PHASE8_DEPLOYMENT_GUIDE.md`)
- [x] Public GitHub + Vercel production URL (operator)
- [x] Controlled live LiteLLM smoke — recorded in `docs/LIVE_PRODUCTION_VERIFICATION.md` (2026-11-29)
- [x] Phase 8.7 — README + live verification doc (judge entry point; no app code changes)

## Phase 8.7 — Final documentation ✅

- [x] `README.md` — judge walkthrough, architecture, verified metrics (linked)
- [x] `docs/LIVE_PRODUCTION_VERIFICATION.md` — production run IDs, costs, limitations
- [x] Agent doc refresh for Workflow B (`docs/AGENTS.md`)

## Stop line (hackathon v1)

Do **not** expand stack (LangGraph, Redis, separate backends, CRM, voice) without explicit approval — see project rules.

### Historical note

Transactional booking and recovery are implemented via **`confirm_workflow_booking`** and **`apply_recovery_plan_transactional`** (Phases 4–5). Legacy TS helpers may remain for tests only.