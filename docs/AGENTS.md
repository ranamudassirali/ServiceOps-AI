# Agents & Tools

## Design rules

- Deterministic tools own pricing, eligibility, scheduling math, and DB writes.
- Agents return **Zod-validated JSON** (parsed in `src/lib/agents/schemas.ts`).
- Supervisor cross-checks proposals before customer confirmation.
- UI shows summaries and tool evidence — not chain-of-thought.

## LLM agents (Phase 3 implemented)

| Agent | Responsibility | Model | Tools (allowlist) |
|-------|----------------|-------|-------------------|
| Planner | Workflow plan, clarification flags | Sonnet | policies, service area, service details |
| Customer Intake | Extract identity, address, problem, preferences | Haiku | `findCustomer`, `validateServiceArea` |
| Triage | Service code, urgency, safety flags | Haiku | policies, service details |
| Supervisor | Validate proposal vs catalogue and constraints | Sonnet | quote, validate booking, slots, technicians |

**Not in booking runtime:** Communication agent, `createCustomer` (customer creation uses deterministic tools where needed).

## LLM agents — Workflow B (Phase 5 implemented)

| Agent | Model | Responsibility | Tools |
|-------|-------|----------------|-------|
| Impact analysis | Haiku | Summarize grounded disruption impact (counts, value at risk) | Impact allowlist via tool bridge |
| Recovery planner | Sonnet | Compare deterministic strategy metrics; recommend strategy id | Recovery planner allowlist |
| Recovery supervisor | Sonnet | Narrate deterministic validation outcome | Supervisor allowlist |

Strategy **candidates** and **`apply_recovery_plan_transactional`** are deterministic; LLMs do not invent slot assignments.

## Orchestration

- Runner: `src/lib/llm/tool-loop.ts` (bounded provider + tool iterations)
- Orchestrator: `src/lib/workflows/booking-preparation.ts`
- Proposal assembly uses deterministic registry tools directly (not LLM-invented prices/slots)

## Shared deterministic tools (Phase 2)

Full registry in `src/lib/tools/registry.ts`. Phase 3 booking agents may only invoke their allowlists (`src/lib/agents/allowlists.ts`).

## Replanning

Supervisor `reject` triggers replan up to **2** attempts within the same LLM request budget.

## Mock vs live verification

- **Mock:** `npm run test` — no LiteLLM spend.
- **Live:** set `LLM_EXECUTION_MODE=live`, `LLM_LIVE_ENABLED=true`, run controlled smoke (see README).

## Phase 4+

| Item | Status |
|------|--------|
| Transactional `confirm_workflow_booking` RPC | **Phase 4 implemented** (apply migration) |
| Legacy TS `createBooking` (non-atomic) | Superseded by RPC for customer confirm |
| Transactional `apply_recovery_plan_transactional` RPC | **Phase 5 implemented** (apply migration) |
| Legacy TS `applyRecoveryPlan` | RPC-first with non-atomic fallback |
| Recovery agents (impact / planner / supervisor) | **Phase 5 implemented** (live on judging deploy; mock in Vitest) |
| Communication agent | Planned Phase 6 |