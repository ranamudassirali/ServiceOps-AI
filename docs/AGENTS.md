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

## Shared deterministic tools (planned)

- Customer lookup/creation
- Service area validation
- Business policy retrieval
- Price calculation
- Technician eligibility
- Availability checking
- Appointment creation
- Scheduling conflict validation
- Impact analysis
- Recovery plan validation
- Schedule updates
- Notification creation

## Tool permissions (planned)

Each agent receives an allowlisted subset. The orchestrator rejects unknown or out-of-scope tool calls before execution.

## Orchestration capabilities (target)

Typed workflow state · structured outputs · conditional routing · cross-agent validation · human approval · execution logs · error handling · session isolation · token/request usage tracking.

## Phase 1

Types in `src/types/` and documentation only — **no agent runtime yet**.