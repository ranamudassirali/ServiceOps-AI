# Commercial booking workflow lifecycle (pre-integration)

## Active workflow guard (`findActiveWorkflowRun`)

`runBookingPreparationWorkflow` rejects a new preparation only when another **booking** workflow in the same demo session has database status `running`.

Statuses **not** blocked for a new preparation:

- `awaiting_clarification`
- `awaiting_confirmation`
- `completed`, `failed`, `cancelled`, `escalated`

## Multiple `awaiting_confirmation` runs

The same demo session may hold several booking runs in `awaiting_confirmation` at once (e.g. customer declined one run and started another, or portal and operations channels independently).

Each run:

- Is scoped by `bookingChannel` and (for portal) `portalCustomerId` for restore APIs.
- Has its own proposal, supervisor accept, and confirm idempotency key namespace.
- Is validated for customer duplicate overlap at preparation (proposal loop) and again at confirm before RPC.

### Risk

Two runs with overlapping proposals for the same customer, service, address, and time window could both reach confirm. Application duplicate checks are not serialized across runs; only `confirm_workflow_booking` holds a per-session advisory transaction lock (Phase 7), which serializes confirms but does **not** today enforce customer-level duplicate overlap inside the RPC (see unverified draft `docs/proposed-migrations/PROPOSED_20251130100017_customer_duplicate_confirm_guard.sql`).

### Recommended targeted fix (post-integration optional)

Do **not** impose a single in-flight workflow per session — that would block legitimate parallel portal and operations flows.

Prefer:

1. App-layer fail-closed duplicate lookup (implemented).
2. Database-level customer duplicate guard inside `confirm_workflow_booking` while holding `pg_advisory_xact_lock` (draft in `docs/proposed-migrations/` — not applied, not deployment-ready).

### UI restore behavior

`pickRestorablePortalWorkflow` / `pickRestorableOperationsWorkflow` return the newest matching **in-flight** run, else the newest **completed** run. Multiple `awaiting_confirmation` runs may require the user to complete or decline the restored run before starting another if the UI only surfaces one active proposal — document for demo scripts.