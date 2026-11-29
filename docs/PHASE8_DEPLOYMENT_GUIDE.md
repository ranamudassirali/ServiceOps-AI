# Phase 8 — Operator deployment guide

Manual steps for public GitHub, Vercel, and **live** LiteLLM judging deployment. **No automatic push or deploy from this repository.**

**Current public production** (https://service-ops-ai.vercel.app/) runs **live** LiteLLM with a configured database budget and Phase 7 security controls. **Mock** mode remains for local development and Vitest only.

**Deadline reference:** November 30, 2026, 2:00 PM Pakistan time (organizer submission).

---

## Prerequisites

- Local repo at commit with clean `npm run test` / `npm run build` (see [PHASE8_IMPLEMENTATION_REPORT.md](./PHASE8_IMPLEMENTATION_REPORT.md)).
- Existing **Supabase** project with Phase 7 migrations applied through `20251128100016` (reuse; do not reset global demo data).
- SSI LiteLLM gateway access (organizer URL); **do not** enable live calls until budget section is complete.
- Vercel account (organizer submission requires a **public** URL).

---

## 1. Create an empty public GitHub repository

1. On GitHub, **New repository** → name e.g. `ServiceOps-AI` → **Public** → **do not** add README, `.gitignore`, or license (local history already exists).
2. Note the remote URL: `https://github.com/<owner>/ServiceOps-AI.git`.

---

## 2. Connect local Git history and push

From `D:\ServiceOps-AI` (or your clone):

```powershell
git remote -v
# If no origin:
git remote add origin https://github.com/<owner>/ServiceOps-AI.git

git branch --show-current
# Expect: master (or rename to main if you prefer — stay consistent with Vercel default)

git push -u origin HEAD
```

**Before push:** complete the secret audit in [PHASE8_IMPLEMENTATION_REPORT.md](./PHASE8_IMPLEMENTATION_REPORT.md). Confirm `.env.local` is not tracked (`git ls-files` should list only `.env.example`).

Optional rename `master` → `main`:

```powershell
git branch -M main
git push -u origin main
```

---

## 3. Import into Vercel

1. [vercel.com/new](https://vercel.com/new) → **Import Git Repository** → select the GitHub repo.
2. Framework preset: **Next.js** (auto-detected).
3. Build command: `npm run build` (default).
4. Output directory: default (Next.js).
5. **Do not** deploy until production environment variables are set (step 5).

There is **no** `vercel.json` in this repo; platform defaults apply.

---

## 4. Configure environment variables (Vercel → Project → Settings → Environment Variables)

Set for **Production** (and Preview if you want parity). Mark secrets as **Sensitive**.

### Required for production judging (live LiteLLM)

| Variable | Value (production) |
|----------|-------------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (server only) |
| `LITELLM_API_KEY` | Organizer gateway key (Sensitive) |
| `LLM_EXECUTION_MODE` | `live` |
| `LLM_LIVE_ENABLED` | `true` |
| `LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M` | Verified pricing (integers) |
| `LLM_PRICE_SONNET_OUTPUT_MICRO_USD_PER_M` | Verified pricing |
| `LLM_PRICE_HAIKU_INPUT_MICRO_USD_PER_M` | Verified pricing |
| `LLM_PRICE_HAIKU_OUTPUT_MICRO_USD_PER_M` | Verified pricing |
| `SECURITY_STRICT` | `true` |
| `ALLOW_LOCAL_SECURITY_BYPASS` | `false` |
| `PHASE7_SECURITY_TESTS_ENABLED` | `false` |
| `AGENT_MODE` | `demo` (or `production` if you want stricter mode flags) |

Also require DB `live_enabled=true` on `llm_global_budget` (`budget_key = 'global'`) after `configure_llm_global_budget` — see §8.

### Strongly recommended (origin safety)

| Variable | Value |
|----------|--------|
| `NEXT_PUBLIC_APP_URL` | Canonical HTTPS URL, e.g. `https://service-ops-ai.vercel.app` |
| `ALLOWED_APP_ORIGINS` | Same URL(s), comma-separated if multiple (preview + production) |

### Optional operator hardening (not used on current public judging deploy)

| Variable | Value |
|----------|--------|
| `DEMO_INIT_API_KEY` | If **set**, `POST /api/demo/session` requires header `x-demo-init-key`. **Unset** on the current public URL so judges initialize without a secret. |

### Optional mock-only bootstrap (local or disposable preview)

| Variable | Value |
|----------|--------|
| `LLM_EXECUTION_MODE` | `mock` |
| `LLM_LIVE_ENABLED` | `false` |
| `LITELLM_API_KEY` | Omit |
| `LLM_PRICE_*` | Omit |

### Defaults (optional overrides)

| Variable | Default if unset |
|----------|------------------|
| `LITELLM_BASE_URL` | Organizer QA gateway URL (see `.env.example`) |
| `LITELLM_REASONING_MODEL` | `claude-sonnet-5-5` |
| `LITELLM_FAST_MODEL` | `claude-haiku` |

- `SUPABASE_ANON_KEY` (not required for app runtime)

**Never** set `NEXT_PUBLIC_*` to service role, LiteLLM key, or init key.

---

## 5. Deploy production

1. Deploy Production from Vercel dashboard (or push to default branch if Git integration auto-deploys).
2. Wait for build success (local reference: Next.js 16.4.6, `cacheComponents` enabled).
3. Open the production URL → landing page loads.

---

## 6. Public smoke testing (judging deployment)

With browser devtools **Network** open:

1. **POST** `/api/demo/session` — on the current public deploy, **no** init key. Expect `200` and session cookie (`serviceops_demo_session`, `Secure` on HTTPS). If you later set `DEMO_INIT_API_KEY`, include `x-demo-init-key`.
2. **Service Desk** — run booking preparation. Expect `executionMode: live` when env + DB budget allow live.
3. Confirm booking when offered → **Dispatch** shows appointment.
4. **Recovery Center** → Marcus preset → analyze → approve & apply.
5. **Mission Control** — agent steps and business tool executions visible for run ids.
6. **Business Impact** — synthetic metrics only.

If mutations return `403` / `UNTRUSTED_ORIGIN`, add the exact browser origin to `ALLOWED_APP_ORIGINS` and `NEXT_PUBLIC_APP_URL`.

**Security note:** With `NODE_ENV=production`, durable Phase 7 RPCs must exist on Supabase. If migrations are missing, rate limits and leases fail closed (503/500 on mutations).

---

## 7. Verify LiteLLM balance and pricing (operator, no app changes)

1. Use organizer channels / LiteLLM dashboard to confirm **remaining** gateway balance (hackathon allocation was **$25**; prior dev usage is **not** auto-synced to the app ledger).
2. Obtain **verified** per-1M-token pricing for Sonnet and Haiku from organizers — do not guess.
3. Record your own estimate of **already spent** credits on the gateway (for `prior_spent_micro_usd`).

**No live HTTP calls** are required for this step unless organizers provide a read-only balance API.

---

## 8. Configure global budget (SQL, after balance verified)

Ledger lives in Supabase (`llm_global_budget`, `budget_key = 'global'`). Micro-USD = USD × 1,000,000.

Example shape (replace placeholders with **your** verified numbers):

```sql
-- Keep live_enabled false until step 10
SELECT public.configure_llm_global_budget(
  <ceiling_micro_usd>,      -- e.g. remaining allowance + small buffer, capped conservatively
  <prior_spent_micro_usd>,  -- gateway spend already consumed BEFORE this ceiling (monotonic; cannot decrease later)
  false
);
```

Interpretation (from RPC):

`remaining_headroom ≈ ceiling_micro_usd - prior_spent_micro_usd - settled_micro_usd - uncertain_micro_usd - reserved_micro_usd`

**Anti double-counting:** `prior_spent_micro_usd` should reflect provider-side spend **not** already represented in `settled_micro_usd` on the row. On first configure, `settled`/`reserved` are typically zero.

Verify row:

```sql
SELECT budget_key, configured, live_enabled, ceiling_micro_usd, prior_spent_micro_usd,
       settled_micro_usd, reserved_micro_usd, uncertain_micro_usd
FROM public.llm_global_budget
WHERE budget_key = 'global';
```

**Do not** run `configure_llm_global_budget` from automated tests (`PHASE7_SECURITY_TESTS_ENABLED=false` in production).

---

## 9. Live execution gate (env + database)

Judging production requires **both**:

1. Vercel env: `LLM_EXECUTION_MODE=live`, `LLM_LIVE_ENABLED=true`, `LITELLM_API_KEY`, verified `LLM_PRICE_*` (see §4).
2. Database:

```sql
SELECT public.configure_llm_global_budget(
  <same_ceiling_micro_usd>,
  <same_or_updated_prior_spent_micro_usd>,
  true   -- live_enabled on global row
);
```

Redeploy after changing env vars. Provider authorization fails closed if either gate is off.

---

## 10. Live smoke tests (minimal spend)

1. One **Service Desk** booking scenario (short request).
2. Confirm Mission Control shows `executionMode: live` and usage when returned.
3. Optionally one **Recovery** analyze (heavier spend) — only if budget allows.
4. Re-check ledger:

```sql
SELECT settled_micro_usd, reserved_micro_usd, uncertain_micro_usd, live_enabled
FROM public.llm_global_budget WHERE budget_key = 'global';
```

To **pause gateway spend** (maintenance), set `LLM_LIVE_ENABLED=false` and/or DB `live_enabled=false` and redeploy. Hackathon judging expects the public deployment to remain on **live** while judges evaluate real agent behavior.

---

## 11. Monitoring and emergency disable

| Action | How |
|--------|-----|
| Stop live spend immediately | Vercel: `LLM_LIVE_ENABLED=false`, redeploy |
| DB kill switch | `configure_llm_global_budget(..., false)` for third arg |
| Uncertain reservations | SQL: `mark_llm_provider_request_uncertain` (operator / support procedure) |
| Abuse on demo init | Optional: set or rotate `DEMO_INIT_API_KEY` (unset on current judging URL); tighten `ALLOWED_APP_ORIGINS` |
| Workflow stuck | Leases expire (DB); check `workflow_execution_leases` for session |

Vercel **Logs** → filter `/api/workflows` and `/api/recovery` for 5xx and `RATE_LIMITED`.

---

## 12. Function runtime and duration limits

- Workflow routes (`/api/workflows/booking/prepare`, `/api/workflows/[runId]/continue`, `/api/recovery/analyze`) run **synchronously** inside one serverless function (no background worker).
- Local integration timings: booking preparation often **6–9s**; recovery analyze can be **7s+** before Vercel cold-start overhead.
- **Maximum duration** depends on your **Vercel plan**, **Fluid Compute** project settings, and any **per-route** `maxDuration` exports. This repo does not ship duration overrides by default — consult current Vercel project limits rather than assuming a fixed cap.
- If timeouts occur, operators adjust platform settings where permitted or monitor logs (`504` / function timeout).

Node.js version: match the Vercel project setting to the version in the dashboard (local dev references `@types/node` ^20).

---

## 13. Final submission checks

- [x] Public GitHub: https://github.com/dev-mudassir-ali/ServiceOps-AI (verify no secrets in tree).
- [x] Public Vercel: https://service-ops-ai.vercel.app/
- [ ] Live workflows complete end-to-end for each judging session (judge browser).
- [x] Live mode tested on production — see [LIVE_PRODUCTION_VERIFICATION.md](./LIVE_PRODUCTION_VERIFICATION.md).
- [x] README lists production URL and verified live metrics (linked).
- [ ] `PHASE7_SECURITY_TESTS_ENABLED=false` on production (operator verify in Vercel).
- [ ] LiteLLM budget headroom reserved for judging window (operator monitor).
- [x] Synthetic data disclaimer in README and product copy (`/how-it-works`).

---

## Migration reference (single Supabase project)

Use the **fifteen-step dependency-safe list** in [DATABASE.md](./DATABASE.md#migrations-dependency-safe-order). Do **not** skip `20261127000002_service_role_grants.sql` (step 2) or apply `supabase/test-fixtures/` in production.

Post-apply:

```sql
SELECT public.preflight_phase7_session_integrity();
-- Expect INTEGRITY_OK
```