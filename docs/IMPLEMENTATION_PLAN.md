# Implementation Plan

## Phase 1 — Foundation ✅

- [x] Next.js App Router + TypeScript strict + Tailwind + Shadcn
- [x] Landing page + dashboard shell + nav placeholders
- [x] Env templates, docs, Cursor rules
- [x] Lint / typecheck / production build green
- [ ] GitHub remote & Vercel deploy (await explicit approval)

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
- [ ] Final appointment mutation (`createBooking`) — **Phase 4**

## Phase 4 — Workflow B (Recovery)

- Impact analysis + Recovery agent + Approval Center
- Schedule mutation tools + notification records
- Recovery Center UX (signature demo)

## Phase 5 — Polish & submission

- Business Impact metrics, How It Works for judges
- Rate limiting / LLM budget guards
- Demo session entry without signup
- Final Vercel env configuration and README demo script

## Stop line

Do **not** start Phase 4 (transactional booking execution) without explicit approval.

### Phase 2 technical debt (unchanged)

- `createBooking` and `applyRecoveryPlan` are not fully atomic — transactional RPCs planned before Phases 4–5 execution.