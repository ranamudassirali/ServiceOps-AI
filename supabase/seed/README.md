# Seed data

Synthetic **Texas Comfort HVAC** data is inserted programmatically when a demo session is initialized:

- `POST /api/demo/session` → creates cookie + runs `src/lib/db/seed/texas-comfort.ts`
- `POST /api/demo/reset` → deletes session-scoped rows and re-seeds

No static SQL seed is required for the hackathon demo. Migrations must be applied first (see `supabase/README.md`).