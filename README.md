# ServiceOps AI

**Tagline:** Understand. Plan. Act. Recover.

Agentic AI operations command center for US field service businesses (initial focus: HVAC). Built for the **SSI Agent-A-Thon 2026** hackathon.

## Status

| Area | Phase 1 (this repo state) | Later phases |
|------|---------------------------|--------------|
| Next.js app shell & landing | **Implemented** | — |
| Multi-agent workflows | **Phase 3–5** (booking + recovery) | Phase 6 polish |
| Supabase persistence | **Phase 2–5** (migrations + tools) | Apply **Phase 4 + 5** RPC migrations |
| LiteLLM live calls | Mock default | Live via env + smoke test |

## Local development

```bash
npm install
cp .env.example .env.local   # add secrets locally only
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the product landing page. Use **Open console** or `/overview` for the dashboard shell.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Production server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript (`strict`) |
| `npm run test` | Vitest unit tests |

## Documentation

- [docs/PRD.md](docs/PRD.md) — product requirements
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system design
- [docs/AGENTS.md](docs/AGENTS.md) — agent roles and tools
- [docs/DATABASE.md](docs/DATABASE.md) — planned Supabase schema
- [docs/UI_DESIGN.md](docs/UI_DESIGN.md) — UI principles
- [docs/HACKATHON_RULES.md](docs/HACKATHON_RULES.md) — compliance constraints
- [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) — phased delivery
- [docs/TESTING.md](docs/TESTING.md) — test strategy

## Phase 5 recovery verification (mock)

1. Apply `supabase/migrations/20251128100006_phase5_transactional_recovery.sql` (required for transactional apply).
2. **Recovery Center** → **One-click: Marcus Rivera** → **Start recovery analysis** → **Approve & apply**.
3. **Dispatch Board** / **Mission Control** / **Business Impact** with workflow run id.

See [docs/PHASE5_IMPLEMENTATION_REPORT.md](docs/PHASE5_IMPLEMENTATION_REPORT.md).

## Phase 3 verification (mock)

1. Apply `supabase/migrations/20251127100003_phase3_workflow_statuses.sql`.
2. `npm run dev` → **AI Service Desk** → Initialize session → Run booking preparation.
3. Open **Mission Control** with the returned run ID.

Default `LLM_EXECUTION_MODE=mock` — no LiteLLM credits consumed.

### Live LiteLLM smoke test (explicit approval only)

```bash
# .env.local — do not commit
LLM_EXECUTION_MODE=live
LLM_LIVE_ENABLED=true
# LITELLM_API_KEY already set locally
```

1. Restart dev server.
2. Run one AC diagnostic example on Service Desk.
3. Confirm Mission Control shows `executionMode: live` and token usage when returned.
4. Revert to `LLM_EXECUTION_MODE=mock` after smoke.

## Phase 7 security (before public judging)

1. Apply Supabase migrations in order: `20251128100009` → `20251128100013` (see [docs/PHASE7_SECURITY_REPORT.md](docs/PHASE7_SECURITY_REPORT.md)).
2. Set `SECURITY_STRICT=true` and `ALLOW_LOCAL_SECURITY_BYPASS=false` on Vercel production.
3. Configure verified `LLM_PRICE_*_MICRO_USD_PER_M` and `configure_llm_global_budget` before any live LiteLLM smoke.

Default local dev keeps `LLM_EXECUTION_MODE=mock` — no gateway spend.

## Security

- Never commit `.env`, API keys, or Supabase service role keys.
- Use **synthetic/demo data only** — no SSI or real client data.
- Runtime LLM access must use the organizer **LiteLLM** gateway (see `.env.example`).

## License

Hackathon submission — confirm license before public reuse.