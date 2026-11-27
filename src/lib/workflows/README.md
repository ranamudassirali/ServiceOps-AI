# Workflows (Phase 3)

## Implemented

- **Booking preparation** (`booking-preparation.ts`) — multi-agent intake → triage → deterministic proposal assembly → supervisor validation with bounded replanning (no `createBooking` in Phase 3).

State persists in `workflow_runs.state_json` with audit rows in `agent_steps` and `tool_executions`.

## Planned (Phase 4+)

- Transactional booking execution (`createBooking` via RPC)
- Recovery workflow B with approval gates