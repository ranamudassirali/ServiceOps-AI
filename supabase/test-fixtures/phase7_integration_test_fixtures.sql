-- Optional integration test fixtures — NOT part of production migration order.
-- Apply manually in an isolated test database after production Phase 7 migrations.

CREATE OR REPLACE FUNCTION public.integration_pg_subtransaction_rollback_probe()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    DROP TABLE IF EXISTS pg_temp.subtransaction_probe_rows;
    CREATE TEMP TABLE pg_temp.subtransaction_probe_rows (x INTEGER) ON COMMIT DROP;
    INSERT INTO pg_temp.subtransaction_probe_rows VALUES (1);
    RAISE EXCEPTION 'integration_probe' USING ERRCODE = '23P01';
  EXCEPTION
    WHEN exclusion_violation THEN
      IF to_regclass('pg_temp.subtransaction_probe_rows') IS NULL THEN
        RETURN jsonb_build_object('ok', true, 'code', 'ROLLED_BACK', 'rolledBack', true);
      END IF;
      RETURN jsonb_build_object('ok', false, 'code', 'PROBE_FAILED', 'message', 'Subtransaction was not rolled back');
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.integration_pg_subtransaction_rollback_probe() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.integration_pg_subtransaction_rollback_probe() FROM anon;
REVOKE ALL ON FUNCTION public.integration_pg_subtransaction_rollback_probe() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.integration_pg_subtransaction_rollback_probe() TO service_role;