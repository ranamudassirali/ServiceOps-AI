# Testing Strategy

## Phase 2 (implemented)

| Command | Purpose |
|---------|---------|
| `npm run test` | Vitest unit tests (no Supabase required) |
| `npm run typecheck` | TypeScript strict |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

### Unit tests (`tests/unit/`)

Pure deterministic logic:

- Approved price / urgency surcharges
- Service area validation
- Technician skill matching
- Appointment overlap detection
- Recovery validation + business impact math

### Integration tests (`tests/integration/`)

- Vitest uses `dotenv` in `tests/setup/load-env.ts` to load `.env` and `.env.local` (Vitest’s `NODE_ENV=test` skips `@next/env` local files). **Credential values are never logged.**
- `database.integration.test.ts` runs when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are present after load — both migrations applied, including `20261127000002_service_role_grants.sql`.
- Without credentials, the suite is **skipped** (not counted as passes).
- Integration tests create isolated `integration-test` demo sessions and delete them in `afterAll`.

## Manual smoke

- `/` landing renders
- `POST /api/demo/session` returns 503 without Supabase; 200 after configuration
- Dashboard shell navigation

## Phase 3 (implemented)

### Unit tests

- `tests/unit/agents.test.ts` — schemas, allowlists, budget, mock provider, safety scenarios
- `tests/unit/tool-loop.test.ts` — mock planner tool loop

All agent tests use **mock** LLM execution — no gateway spend.

### Workflow integration

After applying `20251127100003_phase3_workflow_statuses.sql`, manual smoke:

1. `POST /api/demo/session`
2. `POST /api/workflows/booking/prepare` with AC diagnostic example from Service Desk
3. `GET /api/workflows/{runId}/timeline` — verify agent_steps + tool_executions

## Phase 4+ targets

| Layer | Approach |
|-------|----------|
| Booking execution | Integration test with transactional RPC |
| E2E | Playwright: booking + recovery happy paths |

## LLM testing

- Use mocked OpenAI client in CI (no API spend)
- Never log API keys

## Data

Tests use **synthetic** fixtures only.