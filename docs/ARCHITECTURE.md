# Architecture

## Principles

- **Vercel-first:** Next.js App Router, server route handlers, no separate backend process.
- **Simple orchestration:** Custom TypeScript workflow runner (no LangGraph/Docker/Redis in v1).
- **Deterministic tools:** Pricing, scheduling, DB writes in typed TypeScript with Zod validation.
- **LLM for judgment:** Planning, classification, recovery strategies, supervisor review via LiteLLM.
- **Evidence in UI:** Show decision summaries and tool traces; never expose chain-of-thought.

## High-level diagram

```
Browser (React)
    ↓
Next.js Route Handlers / Server Actions
    ↓
Workflow engine (src/lib/workflows)  [Phase 3]
    ↓
Agents (src/lib/agents) → LLM (LiteLLM) + Tool registry (src/lib/tools)
    ↓
Supabase PostgreSQL (synthetic data)
```

## Repository layout

```
src/app/              Routes (marketing + dashboard groups)
src/components/       UI + layout shell
src/features/         Feature modules (Phase 2+)
src/lib/agents/       Agent definitions
src/lib/tools/        Deterministic business tools
src/lib/workflows/    Workflow A/B state machines
src/lib/llm/          OpenAI-compatible client
src/lib/db/           Supabase access (server-only)
src/lib/security/     Session isolation, permissions
src/lib/validation/   Shared Zod schemas
src/types/            Shared TypeScript types
```

## Model usage

| Use case | Model |
|----------|--------|
| Planning, recovery, supervisor | `claude-sonnet-5-5` |
| Extraction, classification, simple comms | `claude-haiku` |

Budget: $25 LiteLLM cap — reserve ~$17 for judging window.

## Workflow state (planned)

- Typed state object per run
- Structured agent outputs (Zod)
- Tool registry with per-agent allowlists
- Conditional routing, bounded replanning
- Human approval gates
- Persistent execution rows in Supabase
- Per-session isolation

## Phase 1 implemented

- Next.js 16 + TypeScript strict + Tailwind + Shadcn UI
- `getServerEnv()` and `createLlmClient()` scaffolding (no live LLM in Phase 1)
- Dashboard navigation shell

## Phase 2 implemented

- Supabase schema migration + RLS (service-role server access)
- Demo session cookie isolation + init/reset API routes
- Texas Comfort HVAC seed (synthetic)
- Deterministic business tools + Zod validation + tool registry (`src/lib/tools/registry.ts`)
- Vitest unit tests for pricing, scheduling, recovery, service area