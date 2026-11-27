# ServiceOps AI

**Tagline:** Understand. Plan. Act. Recover.

Agentic AI operations command center for US field service businesses (initial focus: HVAC). Built for the **SSI Agent-A-Thon 2026** hackathon.

## Status

| Area | Phase 1 (this repo state) | Later phases |
|------|---------------------------|--------------|
| Next.js app shell & landing | **Implemented** | — |
| Multi-agent workflows | Planned | Phase 3+ |
| Supabase persistence | **Phase 2** (migrations + tools) | Connect + run SQL |
| LiteLLM live calls | Config only | Phase 3+ (budget-aware) |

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

## Security

- Never commit `.env`, API keys, or Supabase service role keys.
- Use **synthetic/demo data only** — no SSI or real client data.
- Runtime LLM access must use the organizer **LiteLLM** gateway (see `.env.example`).

## License

Hackathon submission — confirm license before public reuse.