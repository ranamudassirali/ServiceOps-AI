# Phase 7 — Security Audit & Hardening

Status: **Phase 7.1 code complete** — apply SQL migrations `20251128100009`–`20251128100013` to remote Supabase; see [PHASE7_SECURITY_REPORT.md](./PHASE7_SECURITY_REPORT.md).

## Executive summary

Phases 1–6.1 provided functional booking and recovery workflows with session-scoped data and transactional RPCs. Phase 7 closes production gaps around **global LiteLLM spend**, **atomic rate limiting**, **public demo abuse**, **CSRF/origin checks**, **session isolation**, and **recovery RPC production safety** (removal of integration failure injection).

## Prioritized findings

| ID | Severity | Area | Finding | Remediation (Phase 7) |
|----|----------|------|---------|------------------------|
| S7-01 | **Critical** | LLM budget | Workflow-only in-memory budgets; serverless instances can overspend gateway allocation | `llm_global_budget` ledger + `authorize_llm_provider_request` / `settle_llm_provider_request` |
| S7-02 | **Critical** | Rate limit | Non-atomic count-then-insert on `provider_rate_events` race | Merged into atomic authorize RPC |
| S7-03 | **Critical** | Recovery RPC | `__integrationMutFailAfterFirst` branch in production function | Migration `20251128100010` removes probe |
| S7-04 | **High** | Kill switch | Env-only live gating | Env `LLM_LIVE_ENABLED` + DB `llm_global_budget.live_enabled` (both required) |
| S7-05 | **High** | Pricing | No verified pricing → unbounded reservations | Micro-USD env pricing; live fails without configuration |
| S7-06 | **High** | Concurrency | Unbounded parallel provider calls | Max 3 concurrent leases in authorize RPC |
| S7-07 | **High** | Demo abuse | Unbounded session/init/workflow mutations | `check_api_rate_limit` + route guards |
| S7-08 | **High** | CSRF | Cookie sessions without origin checks on mutations | `assertTrustedMutationOrigin` on sensitive POST routes |
| S7-09 | **Medium** | Headers | No CSP / baseline security headers | `src/middleware.ts` |
| S7-10 | **Medium** | Cross-session | Service role bypasses RLS; FK not composite | Session consistency triggers on appointments / service_requests |
| S7-11 | **Medium** | Errors | Recovery RPC returned `sqlState` to clients | Removed from client payload in `000010` |
| S7-12 | **Medium** | Recovery | Affected-set drift between planning and apply | Post-lock `AFFECTED_SET_STALE` check in `000010` |
| S7-13 | **Low** | Rate limit legacy | `assertGlobalProviderRateLimit` fail-open when table missing | Live path uses RPC; legacy hook no-op under live |

## Verified controls preserved

- HttpOnly demo session cookie; no client-supplied `demo_session_id` authorization.
- Booking / recovery transactional RPCs remain service_role-only (REVOKE PUBLIC/anon/authenticated).
- Mock mode default; no silent fallback from failed live calls.
- Human approval still required for recovery apply and booking confirm.
- Agent tool allowlists unchanged; write tools blocked in booking preparation.

## Operator checklist (before enabling live LiteLLM)

1. Keep `LLM_EXECUTION_MODE=mock` and `LLM_LIVE_ENABLED=false` during development.
2. Apply migrations `20251128100009_phase7_global_llm_controls.sql` and `20251128100010_phase7_recovery_production_hardening.sql`.
3. Set verified `LLM_PRICE_*_MICRO_USD_PER_M` env vars (do not guess Sonnet/Haiku prices).
4. Call `configure_llm_global_budget` with a **conservative** ceiling and known `prior_spent_micro_usd` offset (do not assume $17 remains).
5. Set `live_enabled=true` only in the budget row when ready for judging smoke tests.
6. Flip env `LLM_EXECUTION_MODE=live` and `LLM_LIVE_ENABLED=true` together; disable immediately after smoke.
7. Set `DEMO_INIT_API_KEY` and `ALLOWED_APP_ORIGINS` on public Vercel.

## Phase 8 prep notes (not started)

- Document Vercel Fluid Compute max duration for booking/recovery routes.
- Do not rely on background work after response; workflow leases already time-bound at 120s.
- No deployment in Phase 7.