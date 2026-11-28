# Supabase test fixtures (non-production)

These SQL files are **not** applied by the standard `supabase db push` / production migration sequence.

## `phase7_integration_test_fixtures.sql`

Generic PostgreSQL subtransaction rollback probe used by optional integration tests.

Apply only in isolated CI or local test databases **after** migrations `20251128100009`–`20251128100014`:

```bash
psql "$TEST_DATABASE_URL" -f supabase/test-fixtures/phase7_integration_test_fixtures.sql
```

Recovery rollback coverage should use dedicated recovery fixture data in the same isolated database; the subtransaction probe does not substitute for appointment/notification mutation rollback tests.