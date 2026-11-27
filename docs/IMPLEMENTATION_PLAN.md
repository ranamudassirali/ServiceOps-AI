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

## Phase 3 — Orchestration & Workflow A

- Workflow engine + Planner/Intake/Triage/Supervisor/Communication agents
- Mission Control UI for step/tool streaming
- Service booking E2E with persisted appointment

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

Do **not** start Phase 3 (live LLM agents) without explicit approval.