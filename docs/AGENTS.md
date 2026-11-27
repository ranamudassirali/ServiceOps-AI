# Agents & Tools

## Design rules

- Do not add LLM agents solely to increase agent count.
- Prefer **deterministic tools** for math, eligibility, scheduling, and DB transactions.
- Agents produce **structured outputs** validated with Zod.
- **Supervisor** must cross-check critical actions before writes.
- Display concise **decision summaries**; never show private reasoning.

## LLM agents (planned)

| Agent | Responsibility | Typical model |
|-------|----------------|---------------|
| Planner | Decompose workflow, route, bounded replan | Sonnet |
| Customer Intake | Extract request fields from messages | Haiku |
| Triage | Urgency, service type, eligibility hints | Haiku |
| Recovery | Impact-aware recovery strategies (Workflow B) | Sonnet |
| Supervisor | Validate plans, tool results, policy fit | Sonnet |
| Communication | Customer-facing drafts and confirmations | Haiku |

## Shared deterministic tools (Phase 2 ✅)

Registered in `src/lib/tools/registry.ts`:

- Customer: `findCustomer`, `createCustomer`, `validateServiceArea`
- Policy/pricing: `getBusinessPolicies`, `getServiceDetails`, `calculateServiceQuote`
- Scheduling: `getAvailableSlots`, `getEligibleTechnicians`, `rankEligibleTechnicians`, `validateBooking`, `createBooking`
- Recovery: `getAffectedAppointments`, `markTechnicianUnavailable`, `generateRecoveryCandidates`, `validateRecoveryPlan`, `applyRecoveryPlan`
- Comms/metrics: `createNotification`, `calculateBusinessImpact`

## Tool permissions (Phase 2 ✅)

`ToolPermission` codes + per-agent allowlists (`plannerAllowlist`, `schedulingAllowlist`, `recoveryAllowlist`). Phase 3 orchestrator will enforce before execution.

## Orchestration capabilities (target)

Typed workflow state · structured outputs · conditional routing · cross-agent validation · human approval · execution logs · error handling · session isolation · token/request usage tracking.

## Phase 1

Types in `src/types/` and documentation only.

## Phase 2

Tool registry and deterministic implementations only — **no live LLM agent runtime yet**.