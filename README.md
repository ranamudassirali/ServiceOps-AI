# ServiceOps AI

**Understand. Plan. Act. Recover.**

Autonomous operations command center for US field service businesses (HVAC first). Built for **[SSI Agent-A-Thon 2026](docs/HACKATHON_RULES.md)**.

| | |
|---|---|
| **Live app** | https://service-ops-ai.vercel.app/ |
| **Source** | https://github.com/dev-mudassir-ali/ServiceOps-AI |
| **Verified live runs** | [docs/LIVE_PRODUCTION_VERIFICATION.md](docs/LIVE_PRODUCTION_VERIFICATION.md) (2026-11-29) |
| **Judging execution** | Public production uses **live** LiteLLM (`LLM_EXECUTION_MODE=live`, `LLM_LIVE_ENABLED=true`) with DB budget + Phase 7 security controls |

**Mock mode** remains the default for **local development and automated tests** (no gateway spend).

---

## Project overview

ServiceOps AI combines **multi-agent LLM planning** with **deterministic business tools** and **human approval gates** so a small HVAC operator can book service confidently and **recover the dispatch board** when a technician drops offline. Judges see **agent summaries and tool evidence** in Mission Control — not chain-of-thought.

All operational data is **synthetic** (Texas Comfort HVAC). Notifications are **simulated** (database outbox only).

---

## Business problem

Field service SMBs lose margin and trust when operations are reactive: intake is manual, pricing and slots are inconsistent, and one unavailable tech cascades into missed appointments. ServiceOps AI automates **structured intake and triage**, **supervised booking proposals**, and **strategy-based schedule recovery** with **transactional** database commits.

---

## Solution

1. **Workflow A — Booking:** Natural-language request → planner / intake / triage agents → deterministic quote and slot assembly → supervisor validation → **customer confirmation** → atomic booking RPC.
2. **Workflow B — Recovery:** Disruption report (e.g. Marcus Rivera offline) → grounded impact and **three competing strategies** → recovery planner + supervisor → **manager approval** → atomic recovery RPC → Business Impact metrics.

---

## Core features

- **Service Desk** — AC diagnostic and custom booking scenarios with clarification branches
- **Dispatch Board** — session-scoped appointments after confirm
- **Recovery Center** — one-click Marcus preset, strategy comparison, approve & apply
- **Mission Control** — per-run agent steps, tool attempts, execution mode (mock vs live)
- **Business Impact** — recovery KPIs tied to a workflow run ID (no fabricated charts)
- **How It Works** — judge-facing agent and tool narrative
- **Phase 7 controls** — API rate limits, workflow leases, CSRF/origin checks, global LiteLLM budget ledger

---

## Architecture

```mermaid
flowchart TB
  subgraph client [Browser]
    SD[Service Desk]
    RC[Recovery Center]
    MC[Mission Control]
    BI[Business Impact]
  end

  subgraph vercel [Next.js 16 on Vercel]
    API["Route handlers /api/*"]
    ORCH["TypeScript orchestrators<br/>booking-preparation · recovery"]
    LOOP["Agent tool loop<br/>mock | live LiteLLM"]
    REG["Deterministic tool registry<br/>pricing · slots · eligibility"]
  end

  subgraph data [Supabase PostgreSQL]
    WR[workflow_runs · agent_steps · tool_executions]
    OPS[appointments · disruptions · recovery_plans]
    SEC[llm_global_budget · leases · rate buckets]
    RPC["confirm_workflow_booking<br/>apply_recovery_plan_transactional"]
  end

  SD --> API
  RC --> API
  MC --> API
  BI --> API
  API --> ORCH
  ORCH --> LOOP
  LOOP --> REG
  ORCH --> REG
  REG --> RPC
  LOOP --> WR
  RPC --> OPS
  API --> SEC
```

**Orchestration note:** Agent **roles** (Planner, Intake, etc.) are steps in a single serverless invocation. They are not separate long-running microservices.

Deeper reference: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/AGENTS.md](docs/AGENTS.md) · [docs/DATABASE.md](docs/DATABASE.md).

---

## Agent responsibilities (actual runtime)

### Workflow A — Booking

| Agent | Model (default) | Responsibility | Tool access |
|-------|-----------------|----------------|---------------|
| Planner | Sonnet | Plan steps, clarification flags | Policies, service area, catalogue |
| Customer Intake | Haiku | Extract identity, address, problem | `findCustomer`, `validateServiceArea` |
| Triage | Haiku | Service code, urgency, safety | Policies, service details |
| Supervisor | Sonnet | Validate proposal vs constraints | Quote, validate booking, slots, technicians |

**After agents:** the orchestrator calls registry tools directly for proposal assembly (pricing/slots) — those calls are **not** always initiated by the LLM.

### Workflow B — Recovery

| Agent | Model (default) | Responsibility |
|-------|-----------------|----------------|
| Impact analysis | Haiku | Summarize **grounded** risk counts from deterministic impact tools |
| Recovery planner | Sonnet | Compare strategy metrics, recommend strategy id |
| Recovery supervisor | Sonnet | Narrate deterministic validation outcome |

**Authoritative logic:** strategy generation, conflict checks, and RPC apply are **deterministic**; LLM outputs are Zod-validated JSON.

---

## Workflows (summary)

| Workflow | Human gates | Transaction boundary |
|----------|-------------|----------------------|
| **A — Booking** | Customer **Confirm** / Decline on proposal | `confirm_workflow_booking` — appointment + notification outbox + workflow complete |
| **B — Recovery** | Manager **Approve** or Reject | `apply_recovery_plan_transactional` — schedule advisory lock, ordered row locks, reassignment + recovery notifications |

---

## Technology stack

| Layer | Choice |
|-------|--------|
| App | Next.js **16.4.6** App Router, React 19, TypeScript strict |
| UI | Tailwind 4, Shadcn / Base UI |
| Data | Supabase PostgreSQL, server-only service role |
| Validation | Zod 4 |
| LLM | OpenAI SDK → SSI **LiteLLM** gateway (`claude-sonnet-5-5`, `claude-haiku`) |
| Orchestration | Custom TypeScript workflows (no LangGraph / Redis / Celery) |
| Tests | Vitest |
| Hosting | Vercel (Fluid Compute Node) |

---

## Security and budget protections

- **Secrets server-only** — `SUPABASE_SERVICE_ROLE_KEY`, `LITELLM_API_KEY`, `DEMO_INIT_API_KEY` never in client bundles or `NEXT_PUBLIC_*`
- **Demo session** — HttpOnly cookie; mutations do not trust client-supplied session IDs
- **Production fail-closed** — Phase 7 security RPCs required when `SECURITY_STRICT=true` (Vercel production)
- **Abuse** — durable API rate buckets, workflow execution leases, allowed origins / CSRF on mutations
- **LLM spend** — `authorize_llm_provider_request` / `settle_llm_provider_request` against `llm_global_budget`; live requires **both** `LLM_LIVE_ENABLED=true` and DB `live_enabled`
- **No silent mock fallback** on live provider failures

Details: [docs/PHASE7_SECURITY_REPORT.md](docs/PHASE7_SECURITY_REPORT.md) · [docs/PHASE7_OPERATOR_VERIFICATION.md](docs/PHASE7_OPERATOR_VERIFICATION.md).

---

## Synthetic dataset

- Business: **Texas Comfort HVAC** (fictional)
- ~30 customers, 12 technicians, catalogue services (e.g. **AC_DIAG**), America/Chicago business timezone
- Seeded per **demo session**; reset re-scopes data to the current cookie session

---

## Local setup

```bash
git clone https://github.com/dev-mudassir-ali/ServiceOps-AI.git
cd ServiceOps-AI
npm install
cp .env.example .env.local   # never commit .env.local
```

1. Create a Supabase project and apply migrations using the **dependency-safe fifteen-step list** in [docs/DATABASE.md](docs/DATABASE.md#migrations-dependency-safe-order) (includes `20261127000002_service_role_grants.sql` after the initial schema — not optional).
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`.
3. Local dev: keep `LLM_EXECUTION_MODE=mock` (default in `.env.example`) unless you intentionally enable live + budget SQL.

```bash
npm run dev
```

Open http://localhost:3000 — **Service Desk** (Workflow A), **Recovery Center** (Workflow B), **Mission Control** for evidence.

---

## Deployment (operator)

Public GitHub + Vercel import, Phase 7 migrations, global budget SQL, and live LiteLLM env for hackathon judging.

Full checklist: [docs/PHASE8_DEPLOYMENT_GUIDE.md](docs/PHASE8_DEPLOYMENT_GUIDE.md).

| Variable (production — current judging deploy) | Value |
|------------------------------------------------|-------|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase project |
| `LLM_EXECUTION_MODE` / `LLM_LIVE_ENABLED` | `live` / `true` (with `LITELLM_API_KEY`, verified `LLM_PRICE_*`, and DB `live_enabled`) |
| `SECURITY_STRICT` | `true` |
| `ALLOW_LOCAL_SECURITY_BYPASS` | `false` |
| `PHASE7_SECURITY_TESTS_ENABLED` | `false` |
| `DEMO_INIT_API_KEY` | **Unset** on public judging deploy — judges init without a secret (optional operator hardening: set key + share `x-demo-init-key` only with trusted parties) |
| `NEXT_PUBLIC_APP_URL`, `ALLOWED_APP_ORIGINS` | https://service-ops-ai.vercel.app |

---

## Judge demo walkthrough

Use the **public deployment** in one browser session so workflow IDs stay visible to you.

1. Open https://service-ops-ai.vercel.app/ → **Overview** → **Initialize demo session** (no key required on the current public deployment).
2. **Service Desk** → run built-in **AC diagnostic** booking scenario → wait for proposal → **Confirm** when satisfied.
3. **Dispatch Board** — verify new appointment.
4. **Mission Control** — paste the booking **workflow run ID**; inspect agent steps, tool attempts, execution mode.
5. **Recovery Center** → **One-click: Marcus Rivera** unavailable → **Start recovery analysis**.
6. Compare **three strategies** → note recommendation → **Approve & apply** (manager gate).
7. **Mission Control** — paste recovery run ID; inspect timeline.
8. **Business Impact** — enter the **recovery workflow run ID** if not pre-filled → **Load metrics** (scheduled value at risk ≠ revenue).

**Session scope:** Run IDs from another visitor’s session **cannot** be loaded — evidence is isolated per demo cookie.

**Execution mode:** Mission Control should show **`live`** on the public deployment. Verified metrics and costs: [docs/LIVE_PRODUCTION_VERIFICATION.md](docs/LIVE_PRODUCTION_VERIFICATION.md) (example IDs: booking `9053f6ee-5822-499e-a8df-ff27b2ba06c4`, recovery `705fedd3-e2b2-487f-a728-e8f9d75d5473`).

---

## Verified production highlights (2026-11-29)

Condensed from live smoke — full tables and limitations in [docs/LIVE_PRODUCTION_VERIFICATION.md](docs/LIVE_PRODUCTION_VERIFICATION.md).

| Run | Highlight |
|-----|-----------|
| Booking live | AC_DIAG **$89**, 21 recorded business tool execution attempts (18 ok, 3 failed then successful follow-ups), customer confirm, transactional commit |
| Recovery live | Customer First strategy, 9 affected / 7 recovered, 66.3% value preservation, manager approve + RPC apply |
| Spend snapshot | ~**$0.053** observed provider total incl. gateway tests; ledger settled **$0.065**; no uncertain/reserved balance at snapshot |

**Last automated local verification (not re-run for this README edit):** 162 tests passed, 3 skipped; typecheck, lint (3 unused warnings), build passed.

---

## Known limitations and roadmap

### Limitations

- Workflows run **synchronously** in one serverless request; wall-clock limits depend on your **Vercel plan**, **Fluid Compute** settings, and any **per-route** `maxDuration` configuration (this repo does not ship `vercel.json` or route duration exports by default)
- No background workers; lease expiry bounds stuck runs
- **Simulated** notifications only
- Recovery may leave **unresolved** appointments; **customer timing consent** beyond manager approval is a **remaining product consideration**
- **Scheduled value** metrics are catalogue-based, not collected revenue
- **Not claimed:** exhaustive concurrency testing or full rollback verification

### Roadmap

- Explicit customer reschedule consent / comms templates
- Optional per-route `maxDuration` if operators measure timeouts on their Vercel plan
- Communication agent for outbound message drafting (still simulated send)
- Deeper CRM / voice integrations (out of hackathon v1 scope)

---

## Testing

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Integration tests load `.env.local` when present; Vitest forces mock LLM in `tests/setup/load-env.ts`. See [docs/TESTING.md](docs/TESTING.md).

---

## Mock vs live execution

| Mode | Where | Configuration | Behavior |
|------|--------|---------------|----------|
| **Mock** | Local dev, Vitest | `LLM_EXECUTION_MODE=mock` (default in `.env.example`) | Fixtures in `src/lib/llm/mock-provider.ts`; UI shows simulated execution |
| **Live** | **Public judging deployment** | `LLM_EXECUTION_MODE=live` + `LLM_LIVE_ENABLED=true` + gateway key + `LLM_PRICE_*` + DB `live_enabled` | Real LiteLLM calls; failures do **not** fall back to mock |

---

## Documentation index

| Doc | Topic |
|-----|--------|
| [docs/LIVE_PRODUCTION_VERIFICATION.md](docs/LIVE_PRODUCTION_VERIFICATION.md) | Verified live metrics, costs, limitations |
| [docs/PHASE8_DEPLOYMENT_GUIDE.md](docs/PHASE8_DEPLOYMENT_GUIDE.md) | GitHub, Vercel, env, budget, smoke |
| [docs/PHASE8_IMPLEMENTATION_REPORT.md](docs/PHASE8_IMPLEMENTATION_REPORT.md) | Phase 8 readiness report |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Phased delivery status |
| [docs/PHASE7_OPERATOR_VERIFICATION.md](docs/PHASE7_OPERATOR_VERIFICATION.md) | Migrations & budget SQL |
| [docs/PHASE7_SECURITY_REPORT.md](docs/PHASE7_SECURITY_REPORT.md) | Security controls |
| [docs/PRD.md](docs/PRD.md) | Product requirements |
| [docs/HACKATHON_RULES.md](docs/HACKATHON_RULES.md) | Organizer constraints |

---

## Security

Never commit `.env*` except `.env.example`. Do not expose `SUPABASE_SERVICE_ROLE_KEY` or `LITELLM_API_KEY` in client code or public env vars.

---

## License

Hackathon submission — confirm license before public reuse outside the event.