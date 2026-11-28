# Implementation Plan

## Phase 1 — Foundation ✅

- [x] Next.js App Router + TypeScript strict + Tailwind + Shadcn
- [x] Landing page + dashboard shell + nav placeholders
- [x] Env templates, docs, Cursor rules
- [x] Lint / typecheck / production build green
- [ ] GitHub remote & Vercel deploy (operator — see `docs/PHASE8_DEPLOYMENT_GUIDE.md`)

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
- [ ] Apply Phase 7 migrations `000009`–`000012`, `000014`–`000016` to remote Supabase (manual); optional test fixtures under `supabase/test-fixtures/`; see `docs/PHASE7_OPERATOR_VERIFICATION.md`
- [ ] Configure conservative budget + live smoke (explicit approval only)
- [ ] Final Vercel env configuration and README demo script

## Phase 8 — Deployment preparation (current)

- [x] Deployment readiness review and blocker list (`docs/PHASE8_IMPLEMENTATION_REPORT.md`)
- [x] Pre-push secret audit (local tooling; enable GitHub scanning after push)
- [x] Environment inventory and Vercel operator guide (`docs/PHASE8_DEPLOYMENT_GUIDE.md`)
- [x] README judge-facing refresh (no fabricated metrics; URL placeholder)
- [x] Verification suite re-run (typecheck, lint, test, build)
- [ ] Operator: public GitHub push
- [ ] Operator: Vercel mock production deploy + smoke
- [ ] Operator: global budget + controlled live LiteLLM (explicit approval)

## Stop line

Do **not** start Phase 4 (transactional booking execution) without explicit approval.

### Phase 2 technical debt (unchanged)

- `createBooking` and `applyRecoveryPlan` are not fully atomic — transactional RPCs planned before Phases 4–5 execution.