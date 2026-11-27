# Implementation Plan

## Phase 1 — Foundation ✅ (current)

- [x] Next.js App Router + TypeScript strict + Tailwind + Shadcn
- [x] Landing page + dashboard shell + nav placeholders
- [x] Env templates, docs, Cursor rules
- [x] Lint / typecheck / production build green
- [ ] GitHub remote & Vercel deploy (await explicit approval)

## Phase 2 — Data & tools

- Supabase project + migrations (`demo_sessions`, core entities)
- Seed synthetic HVAC dataset
- Implement deterministic tools in `src/lib/tools/`
- Zod schemas in `src/lib/validation/`
- Server-only Supabase client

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

Do **not** start Phase 2 automatically after Phase 1 without an explicit go-ahead.