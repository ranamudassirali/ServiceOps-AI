# Phase 4 — Transactional Autonomous Service Booking (Implementation Report)

## 1. Implementation plan

| Area | Deliverable | Status |
|------|-------------|--------|
| Transactional RPC | `confirm_workflow_booking` | Implemented in migration SQL |
| Confirmation API | `POST /api/workflows/[runId]/confirm` | Implemented |
| Deterministic confirm path | No LLM on confirm | Implemented |
| Service Desk UI | Proposal + Confirm & Book | Implemented |
| Dispatch Board | `/dispatch` + `/api/dispatch/appointments` | Implemented |
| Notifications | Simulated outbox via RPC | Implemented |
| Mission Control evidence | Agent steps + tool audits on confirm | Implemented |
| Scheduling performance | Batched `scheduling-snapshot` reads | Measured on Supabase |
| Supervisor tool audit | Live run failure analysis | Documented below |
| Tests | Unit + integration (RPC-gated) | 80 passed, 4 skipped |

## 2. Transactional booking architecture

```
Customer Confirm (Service Desk)
  → POST /api/workflows/[runId]/confirm (cookie session scope)
  → runBookingConfirmation (TypeScript, no LLM)
      → agent_step: customer confirmation
      → validateBooking (deterministic)
      → RPC confirm_workflow_booking (single DB transaction)
          → lock workflow_runs FOR UPDATE
          → read proposal from state_json (authoritative)
          → validate session, supervisor accept, catalogue price, skills, shift, conflicts
          → insert service_requests + appointments + approvals + notifications
          → workflow status completed
      → agent_step + tool_execution audit rows
```

Browser payload supplies only `customerConfirmed`, `idempotencyKey`, and optional `decline`. Prices, technician IDs, slots, and service codes are **not** accepted from the client.

## 3. Migration file and manual application

**File:** `supabase/migrations/20251127100004_phase4_transactional_booking.sql`

**Includes:**

- Unique index on notifications per appointment (idempotent simulated confirmations)
- `confirm_workflow_booking(...)` — `SECURITY DEFINER`, fixed `search_path = public`
- `REVOKE` from `PUBLIC` / `anon` / `authenticated`; `GRANT EXECUTE` to `service_role` only

**Apply manually** (Supabase SQL Editor or CLI after approval):

```sql
-- Paste contents of 20251127100004_phase4_transactional_booking.sql
```

Until applied, confirmation returns `RPC_NOT_DEPLOYED` and integration booking tests remain skipped.

## 4. Confirmation endpoint

- **Route:** `POST /api/workflows/[runId]/confirm`
- **Body (Zod):** `{ customerConfirmed, idempotencyKey, decline? }`
- **Responses:** `200` booked / idempotent replay; `409` stale proposal or conflict; `422` validation / RPC rejection

## 5. Transaction and concurrency guarantees

- Workflow row locked `FOR UPDATE` at RPC entry
- Technician row locked `FOR UPDATE` before appointment insert
- GiST exclusion constraint `appointments_no_overlap_active` preserved
- Appointment idempotency key: `workflow-{runId}-{clientKey}`
- Unique violation / existing idempotency → `ALREADY_BOOKED` (no double book)
- Failed exclusion → `SCHEDULE_CONFLICT` (full function transaction rolls back)
- Service request + appointment + approval + notification succeed together or not at all

## 6. Dispatch Board implementation

- **UI:** `src/features/dispatch/dispatch-board-client.tsx`
- **API:** `GET /api/dispatch/appointments` (session cookie scoped)
- Filters: status (server), technician name (client), displays Chicago-local times

## 7. Notification outbox implementation

RPC inserts `notifications` with:

- Prefix `[SIMULATED — demo outbox]`
- Status `simulated_queued`
- `related_entity_type = appointment`
- Unique index prevents duplicate booking notifications on retry

## 8. Mission Control changes

Confirmation path appends persisted rows:

| step_order | agent | phase | summary |
|------------|-------|-------|---------|
| 900 | customer | confirmation | Explicit confirm / decline |
| — | tool | `validateBooking` | Final deterministic validation |
| — | tool | `createBooking` | RPC metadata + result |
| 901 | orchestrator | booking_confirmation | Rollback / failure evidence |
| 902 | orchestrator | booking_confirmation | Success + notification id |

No LLM steps are added during confirmation.

## 9. Scheduling performance measurements (actual Supabase project)

Measured via `tests/integration/scheduling-performance.integration.test.ts` on synthetic Texas Comfort seed:

| Tool | Before (live run evidence) | After (measured) |
|------|---------------------------|------------------|
| `getAvailableSlots` | ~39,488 ms | **1,099 ms** |
| `getEligibleTechnicians` | ~2,351 ms | **290 ms** |
| Supervisor `getEligibleTechnicians` | ~2,436 ms | Same batched path |

**Change:** `scheduling-snapshot.ts` loads active technicians, skills, shifts, and active appointments in four parallel queries, then filters slots in memory.

## 10. Supervisor failure investigation (run `1fa7241e-bd8e-4d1b-a7af-ba3296543420`)

Queried `tool_executions` for failed supervisor-phase tools:

| Tool | error_code |
|------|------------|
| getServiceDetails | INVALID_INPUT |
| validateServiceArea | INVALID_INPUT |
| validateBooking | INVALID_INPUT |
| getEligibleTechnicians | INVALID_INPUT |
| calculateServiceQuote | INVALID_INPUT |
| getAvailableSlots | INVALID_INPUT |

**Root cause:** LLM tool arguments did not match Zod schemas (snake_case field names, missing required UUIDs / ISO datetimes) — not authorization or business-rule rejection.

**Mitigations shipped:**

- `normalizeAgentToolInput` maps snake_case scheduling fields
- Clearer tool descriptions with required JSON fields
- Supervisor prompt: use exact proposal UUIDs and ISO slot times

Failed tool rows are **retained** in Mission Control as evidence.

## 11. Test results

```
npm run typecheck  — pass
npm run lint       — pass (dispatch set-state warnings resolved)
npm run test       — 85 passed (includes 5 transactional integration tests)
npm run build      — pass
```

**Booking confirmation integration:** 5/5 passed (RPC probe + transactional scenarios).

## 12. RPC probe note (Vitest)

Root cause of prior “4 skipped” state: `it.skipIf(() => !migrationReady)` evaluated at **test collection time** while `migrationReady` was still `false` in `beforeAll`. The RPC was deployed and returned business `NOT_FOUND`; detection was not the failure mode.

Probe now uses short idempotency key → `INVALID_INPUT` via `probeConfirmWorkflowBookingRpc`.

## 13. Remaining blockers

1. Optional **hardening migration** `20251127100005_phase4_booking_rpc_hardening.sql` (manual apply).
2. End-to-end **Confirm & Book** smoke after migration (Service Desk → Dispatch Board).
3. Phase 5 recovery workflow — explicitly out of scope.

## 14. End-to-end booking verification instructions

1. Apply Phase 4 migration SQL on Supabase.
2. `npm run dev` with `LLM_EXECUTION_MODE=mock` (or approved live).
3. Service Desk → Initialize session → Run booking preparation → note `runId`.
4. Review proposal panel (not booked).
5. Click **Confirm & Book** → expect appointment reference.
6. Mission Control → load `runId` → see confirmation + `validateBooking` + `createBooking` audits.
7. Dispatch Board → refresh → new `confirmed` appointment.
8. Optional: repeat confirm with same idempotency key → single appointment.

---

Phase 5 (recovery workflow) was **not** started per instructions.