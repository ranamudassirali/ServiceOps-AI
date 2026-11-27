# Database (Supabase PostgreSQL)

**Status:** Planned for Phase 2. Phase 1 does not connect to Supabase.

## Data policy

- **Synthetic/demo data only** for hackathon demos.
- No SSI internal or real customer PII.
- Service role key **server-only**; never expose to the browser.

## Planned core entities

| Entity | Purpose |
|--------|---------|
| `demo_sessions` | Isolated judge/demo tenant scope |
| `customers` | Synthetic customer records |
| `technicians` | Skills, territories, calendars |
| `appointments` | Booked visits |
| `workflow_runs` | Execution metadata and phase |
| `agent_steps` | Ordered agent decisions (summary text) |
| `tool_executions` | Tool name, args hash, result summary |
| `approvals` | Human approval queue |
| `notifications` | Outbound message records |

## Row-level access (planned)

- All operational tables keyed by `demo_session_id`.
- API handlers derive session from cookie or demo link token.
- Prevent cross-session reads/writes at the query layer.

## Migrations

SQL migrations will live under `supabase/migrations/` when Phase 2 starts. See `supabase/README.md`.

## Phase 1

Environment variable names only in `.env.example`.