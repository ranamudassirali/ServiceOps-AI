# ServiceOps AI

**Understand. Plan. Act. Recover.**

Autonomous operations command center for US field service businesses (HVAC first). Built for **SSI Agent-A-Thon 2026**.

**Live deployment:** *Not deployed yet — operator will add the public Vercel URL after Phase 8.*

## Business problem

Small and mid-size HVAC companies lose revenue and customer trust when dispatch is reactive: booking intake is manual, schedule changes cascade, and recovery after technician disruption is slow. ServiceOps AI coordinates **multi-agent planning**, **deterministic business tools**, and **supervised execution** so operators can book service confidently and **recover schedules autonomously** when a tech goes offline.

## What makes recovery unique

When a technician disruption hits (e.g. Marcus Rivera offline), the system:

1. Computes **business impact** (appointments at risk, preserved value, delay).
2. Generates **candidate recovery strategies** (deterministic, explainable).
3. Runs **Recovery + Supervisor agents** with tool evidence.
4. Requires **manager approval**, then applies **`apply_recovery_plan_transactional`** — atomic reschedule with schedule locks and idempotency.

Synthetic demo metrics only (not real revenue).

## Workflows

| Workflow | Flow |
|----------|------|
| **A — Booking** | Customer request → Planner → Intake → Triage → pricing/scheduling tools → Supervisor → customer confirmation → `confirm_workflow_booking` RPC |
| **B — Recovery** | Disruption → impact → strategy candidates → Recovery planner → Supervisor → manager approval → transactional recovery → Business Impact |

## Architecture

```
Browser (Service Desk, Recovery Center, Mission Control)
    → Next.js Route Handlers (/api/*)
    → TypeScript orchestrators (booking + recovery)
    → Agent tool loop (mock | live LiteLLM)
    → Deterministic tools (pricing, slots, eligibility, RPCs)
    → Supabase PostgreSQL (sessions, workflows, ledger, leases)
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/AGENTS.md](docs/AGENTS.md).

## Technology stack

Next.js 16 App Router · TypeScript (strict) · Tailwind · Shadcn · Supabase · Zod · OpenAI SDK (LiteLLM-compatible) · Vitest · Vercel.

## Local setup

```bash
npm install
cp .env.example .env.local   # secrets only in .env.local — never commit
```

Apply all SQL migrations under `supabase/migrations/` to your Supabase project (in filename order). See [docs/DATABASE.md](docs/DATABASE.md) and [docs/PHASE7_OPERATOR_VERIFICATION.md](docs/PHASE7_OPERATOR_VERIFICATION.md).

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use **Service Desk** for Workflow A and **Recovery Center** for Workflow B. **Mission Control** shows agent steps and tool traces.

## Environment configuration

Copy from `.env.example`. Full inventory and production values are in [docs/PHASE8_DEPLOYMENT_GUIDE.md](docs/PHASE8_DEPLOYMENT_GUIDE.md).

| Variable | Required (prod) | Visibility |
|----------|-----------------|------------|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server only |
| `LLM_EXECUTION_MODE` | Yes (`mock` initially) | Server only |
| `LLM_LIVE_ENABLED` | Yes (`false` initially) | Server only |
| `SECURITY_STRICT` | Yes (`true` on Vercel) | Server only |
| `ALLOW_LOCAL_SECURITY_BYPASS` | Yes (`false` on Vercel) | Server only |
| `PHASE7_SECURITY_TESTS_ENABLED` | Yes (`false` on Vercel) | Server only |
| `DEMO_INIT_API_KEY` | Recommended (public demo) | Server only |
| `ALLOWED_APP_ORIGINS`, `NEXT_PUBLIC_APP_URL` | Recommended | Public URL in `NEXT_PUBLIC_*` |
| `LITELLM_*`, `LLM_PRICE_*` | Only when enabling live | Server only |

`SUPABASE_ANON_KEY` is optional (integration tests only; app uses service role server-side).

## Testing

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Integration tests use `.env.local` when present; Vitest forces `LLM_EXECUTION_MODE=mock` and `LLM_LIVE_ENABLED=false` in `tests/setup/load-env.ts`. See [docs/TESTING.md](docs/TESTING.md).

## Mock vs live execution

| Mode | Configuration | Behavior |
|------|---------------|----------|
| **Mock** (default) | `LLM_EXECUTION_MODE=mock` | Deterministic fixtures in `src/lib/llm/mock-provider.ts`; UI shows simulated execution |
| **Live** | `LLM_EXECUTION_MODE=live` + `LLM_LIVE_ENABLED=true` + gateway key + verified `LLM_PRICE_*` + DB budget `live_enabled` | Real SSI LiteLLM calls; failures do **not** fall back to mock |

Initial public deployment should stay on **mock** until the operator completes budget and smoke steps in the deployment guide.

## Security boundaries

- Service role and LiteLLM credentials are **server-only** (`src/lib/db/client.ts`, route handlers).
- Demo identity is an **HttpOnly** cookie; mutations do not trust client-supplied session IDs.
- Phase 7 **durable** controls: API rate limits, workflow leases, CSRF/origin checks, global LLM ledger (when migrations applied).
- Production (`NODE_ENV=production`) **fails closed** if security RPCs are missing unless explicitly bypassed (bypass is disabled on Vercel).

## Synthetic data

All operational data is **synthetic** (Texas Comfort HVAC seed). No SSI or real customer data.

## Demo walkthrough (mock, for judges)

1. Landing → open console / **Overview**.
2. **Service Desk** → initialize session (if prompted, use demo init key in production) → run a booking scenario → confirm when proposal is ready → check **Dispatch Board**.
3. **Recovery Center** → **One-click: Marcus Rivera** → Start recovery analysis → **Approve & apply**.
4. **Business Impact** and **Mission Control** (workflow run id) for evidence.
5. **How It Works** for agent/tool narrative.

## Known limitations

- Synchronous workflow routes run entirely inside one serverless invocation; long **live** runs may need Vercel Pro duration limits (see deployment guide).
- No background workers; leases time-bound in the database.
- `SUPABASE_ANON_KEY` is not used by the production app path.
- Global LiteLLM budget must be configured manually in SQL before live judging spend.
- Post–Phase 7 **deployed** live smoke not yet recorded (operator task after Vercel).

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Production server locally |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript strict |
| `npm run test` | Vitest |

## Documentation

| Doc | Topic |
|-----|--------|
| [docs/PHASE8_DEPLOYMENT_GUIDE.md](docs/PHASE8_DEPLOYMENT_GUIDE.md) | GitHub, Vercel, env, budget, smoke tests |
| [docs/PHASE8_IMPLEMENTATION_REPORT.md](docs/PHASE8_IMPLEMENTATION_REPORT.md) | Phase 8 readiness report |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Phased delivery status |
| [docs/PHASE7_OPERATOR_VERIFICATION.md](docs/PHASE7_OPERATOR_VERIFICATION.md) | Migrations & budget SQL |
| [docs/PHASE7_SECURITY_REPORT.md](docs/PHASE7_SECURITY_REPORT.md) | Security controls |
| [docs/PRD.md](docs/PRD.md) | Product requirements |
| [docs/HACKATHON_RULES.md](docs/HACKATHON_RULES.md) | Organizer constraints |

## Security

Never commit `.env*` except `.env.example`. Do not expose `SUPABASE_SERVICE_ROLE_KEY` or `LITELLM_API_KEY` in client code or `NEXT_PUBLIC_*` variables.

## License

Hackathon submission — confirm license before public reuse.