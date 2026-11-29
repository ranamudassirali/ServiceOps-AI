# Supabase setup (Phase 2)

**Synthetic data only.** Never load SSI or real customer data.

## 1. Create project

Create a Supabase project (free tier is fine). Copy:

- Project URL → `SUPABASE_URL`
- `service_role` secret → `SUPABASE_SERVICE_ROLE_KEY` (server-only, Vercel + `.env.local`)
- `anon` key → `SUPABASE_ANON_KEY` (optional for Phase 2; server uses service role)

## 2. Apply migrations (manual, dependency-safe order)

Open **SQL Editor** and run migrations in the **numbered order** in [docs/DATABASE.md](../docs/DATABASE.md#migrations-dependency-safe-order). Do **not** assume alphabetical order is correct: `20261127000002_service_role_grants.sql` must run **right after** `20251127000001_initial_schema.sql` (grants are easy to miss because of the `2026` filename prefix).

Without the grants migration, the service role key can return `permission denied for table demo_sessions`.

Do **not** apply `supabase/test-fixtures/` on production unless you are running optional integration probes.

No grants are given to `anon` or `authenticated`. The Next.js server uses the service role (bypasses RLS).

Do **not** apply migrations to a remote project from the agent without your explicit approval.

## 3. Configure app

```bash
cp .env.example .env.local
# set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
```

## 4. Initialize demo session

With the dev server running:

```bash
curl -X POST http://localhost:3000/api/demo/session -c cookies.txt
```

The response returns `demoSessionId`. An HTTP-only cookie isolates judge sessions.

Reset current session data:

```bash
curl -X POST http://localhost:3000/api/demo/reset -b cookies.txt
```

## 5. Seed content

Seeding is automatic on init/reset via `src/lib/db/seed/texas-comfort.ts` (Texas Comfort HVAC — Dallas).

See `supabase/seed/README.md` for dataset summary.