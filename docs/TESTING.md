# Testing Strategy

## Phase 1

Manual smoke:

- `/` landing renders
- `/overview` shell navigation works
- Mobile nav sheet opens

Automated (to add in Phase 2+):

- `npm run typecheck`
- `npm run lint`
- `npm run build`

## Phase 2+ targets

| Layer | Approach |
|-------|----------|
| Tools | Unit tests with fixed fixtures (pricing, conflicts) |
| Validation | Zod schema contract tests |
| Workflows | Integration tests with mocked LLM |
| API routes | Route handler tests |
| E2E | Playwright: booking + recovery happy paths |

## LLM testing

- Use mocked OpenAI client in CI (no API spend)
- Optional manual “smoke LLM” script outside CI with rate limits
- Never log API keys or full prompts containing secrets

## Data

Tests must use **synthetic** fixtures only.

## Directory

`tests/` reserved for future automated suites. No tests required for Phase 1 acceptance.