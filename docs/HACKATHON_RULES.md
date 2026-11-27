# Hackathon Rules & Compliance

## Organizer constraints

- Individual development
- Own **public** GitHub repository
- **Public** Vercel deployment
- **Public or synthetic** business data only
- **No** SSI internal data or real client/customer data
- Runtime LLM calls via **SSI LiteLLM** gateway only
- Genuine agent planning, tool calling, handoffs, validation, execution
- Working end-to-end workflows with **visible execution steps**
- Protect API keys and credentials
- Submission: **November 30, 2026, 2 PM PKT**

## LiteLLM

- Base URL: `https://apissidevbuddy-qa.ssidecisions.com/litellm/v1`
- Reasoning: `claude-sonnet-5-5`
- Fast: `claude-haiku`
- Budget: $25 total; ~60 RPM; reserve funds for judging
- API validity ~December 29, 2026

## Engineering guardrails

- Do not commit secrets (`.env*` gitignored; `.env.example` committed)
- No live LLM calls during Phase 1 scaffolding
- No destructive tool operations without approval gates
- Keep app operational through judging window

## Evaluation (equal weight)

1. Completeness & multi-agent orchestration  
2. Technical execution  
3. Creativity & uniqueness  
4. Business value  
5. Presentation & live product  