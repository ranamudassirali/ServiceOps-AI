import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const src = readFileSync(
  join(root, "supabase/migrations/20251128100009_phase7_global_llm_controls.sql"),
  "utf8",
);

function extractFunction(name) {
  const re = new RegExp(
    `CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$\\$;`,
    "m",
  );
  const m = src.match(re);
  if (!m) throw new Error(`Missing ${name}`);
  return m[0];
}

function parameterizeBudget(sql, fnName) {
  const testKey = "phase7_integration_test";
  let out = sql;
  if (fnName === "authorize_llm_provider_request") {
    out = out.replace(
      /p_lease_seconds INTEGER DEFAULT 120\n\)/,
      "p_lease_seconds INTEGER DEFAULT 120,\n  p_budget_key TEXT DEFAULT 'global'\n)",
    );
    out = out.replace(
      "p_lease_seconds INTEGER DEFAULT 120\n)",
      "p_lease_seconds INTEGER DEFAULT 120,\n  p_budget_key TEXT DEFAULT 'global'\n)",
    );
    out = out.replace(
      /IF p_lease_seconds IS NULL[\s\S]*?END IF;\n\n  PERFORM pg_advisory_xact_lock\(hashtext\('serviceops_llm_global'\)\);/,
      `IF p_lease_seconds IS NULL OR p_lease_seconds < 30 OR p_lease_seconds > 300 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'lease_seconds out of range (30..300)');
  END IF;
  IF p_budget_key IS NULL OR p_budget_key NOT IN ('global', '${testKey}') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'budget_key invalid');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || p_budget_key));`,
    );
    out = out.replaceAll("WHERE budget_key = 'global'", "WHERE budget_key = p_budget_key");
    out = out.replace(
      /INSERT INTO public\.llm_budget_reservations \(\n    request_id, demo_session_id,/,
      "INSERT INTO public.llm_budget_reservations (\n    request_id, budget_key, demo_session_id,",
    );
    out = out.replace(
      /\) VALUES \(\n    p_request_id, p_demo_session_id,/,
      ") VALUES (\n    p_request_id, p_budget_key, p_demo_session_id,",
    );
    out = out.replace(
      /WHERE idempotency_scope = p_idempotency_scope\n    FOR UPDATE;/g,
      "WHERE idempotency_scope = p_idempotency_scope\n      AND budget_key = p_budget_key\n    FOR UPDATE;",
    );
    out = out.replace(
      /WHERE request_id = p_request_id\n  FOR UPDATE;/,
      "WHERE request_id = p_request_id\n    AND budget_key = p_budget_key\n  FOR UPDATE;",
    );
  }

  if (fnName.startsWith("settle_llm")) {
    out = out.replace(
      /p_calculated_from_verified_pricing BOOLEAN DEFAULT FALSE\n\)/,
      "p_calculated_from_verified_pricing BOOLEAN DEFAULT FALSE,\n  p_budget_key TEXT DEFAULT NULL\n)",
    );
    out = out.replace(
      "PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm_global'));",
      `v_bkey := COALESCE(p_budget_key, NULL);
  SELECT budget_key INTO v_bkey FROM public.llm_budget_reservations WHERE request_id = p_request_id;
  IF v_bkey IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;
  IF v_bkey NOT IN ('global', '${testKey}') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'budget_key invalid');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || v_bkey));`,
    );
    out = out.replace(
      "DECLARE\n  v_row public.llm_budget_reservations%ROWTYPE;",
      "DECLARE\n  v_row public.llm_budget_reservations%ROWTYPE;\n  v_bkey TEXT;",
    );
    out = out.replaceAll("WHERE budget_key = 'global'", "WHERE budget_key = v_bkey");
  }

  if (fnName === "mark_llm_provider_request_uncertain") {
    out = out.replace(
      /\)\nRETURNS JSONB\nLANGUAGE plpgsql\nSECURITY DEFINER\nSET search_path = public\nAS \$\$\nDECLARE\n  v_row/,
      ")\nRETURNS JSONB\nLANGUAGE plpgsql\nSECURITY DEFINER\nSET search_path = public\nAS $$\nDECLARE\n  v_bkey TEXT;\n  v_row",
    );
    out = out.replace(
      "PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm_global'));",
      `SELECT budget_key INTO v_bkey FROM public.llm_budget_reservations WHERE request_id = p_request_id;
  IF v_bkey IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || v_bkey));`,
    );
    out = out.replaceAll("WHERE budget_key = 'global'", "WHERE budget_key = v_bkey");
  }

  return out;
}

const header = `-- Phase 7.4 — integration-test budget namespace (same Supabase project; never touches judging ledger)

INSERT INTO public.llm_global_budget (budget_key, ceiling_micro_usd, prior_spent_micro_usd, live_enabled, configured)
VALUES ('phase7_integration_test', 0, 0, FALSE, FALSE)
ON CONFLICT (budget_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.configure_llm_integration_test_budget(
  p_ceiling_micro_usd BIGINT,
  p_prior_spent_micro_usd BIGINT,
  p_live_enabled BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.llm_global_budget%ROWTYPE;
BEGIN
  IF p_ceiling_micro_usd IS NULL OR p_ceiling_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'ceiling required');
  END IF;
  IF p_prior_spent_micro_usd IS NULL OR p_prior_spent_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'prior_spent required');
  END IF;

  SELECT * INTO v_row FROM public.llm_global_budget WHERE budget_key = 'phase7_integration_test' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'integration test budget row missing');
  END IF;

  IF v_row.reserved_micro_usd > 0 AND p_live_enabled IS TRUE AND v_row.live_enabled IS DISTINCT FROM TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RESERVATIONS_OPEN', 'message', 'Outstanding test reservations block live enable');
  END IF;

  IF p_prior_spent_micro_usd < v_row.prior_spent_micro_usd THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PRIOR_SPENT_DECREASE_BLOCKED', 'message', 'prior_spent cannot decrease');
  END IF;

  IF p_live_enabled IS TRUE
    AND p_ceiling_micro_usd
      < p_prior_spent_micro_usd + v_row.settled_micro_usd + v_row.uncertain_micro_usd + v_row.reserved_micro_usd
  THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CEILING_UNDERCOMMITTED', 'message', 'ceiling below committed spend buckets');
  END IF;

  UPDATE public.llm_global_budget
  SET ceiling_micro_usd = p_ceiling_micro_usd,
      prior_spent_micro_usd = p_prior_spent_micro_usd,
      live_enabled = COALESCE(p_live_enabled, FALSE),
      configured = TRUE,
      updated_at = NOW()
  WHERE budget_key = 'phase7_integration_test';

  RETURN jsonb_build_object('ok', true, 'code', 'BUDGET_CONFIGURED', 'budgetKey', 'phase7_integration_test');
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_llm_integration_test_ledger()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:phase7_integration_test'));

  DELETE FROM public.provider_concurrency_leases
  WHERE request_id IN (
    SELECT request_id FROM public.llm_budget_reservations WHERE budget_key = 'phase7_integration_test'
  );

  DELETE FROM public.llm_budget_reservations WHERE budget_key = 'phase7_integration_test';

  UPDATE public.llm_global_budget
  SET reserved_micro_usd = 0,
      settled_micro_usd = 0,
      uncertain_micro_usd = 0,
      live_enabled = FALSE,
      configured = FALSE,
      updated_at = NOW()
  WHERE budget_key = 'phase7_integration_test';

  RETURN jsonb_build_object('ok', true, 'code', 'TEST_LEDGER_RESET', 'budgetKey', 'phase7_integration_test');
END;
$$;

`;

const authorize = parameterizeBudget(extractFunction("authorize_llm_provider_request"), "authorize_llm_provider_request");
const settle = parameterizeBudget(extractFunction("settle_llm_provider_request"), "settle_llm_provider_request");
const mark = parameterizeBudget(extractFunction("mark_llm_provider_request_uncertain"), "mark_llm_provider_request_uncertain");

const grants = `
REVOKE ALL ON FUNCTION public.configure_llm_integration_test_budget(BIGINT, BIGINT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.configure_llm_integration_test_budget(BIGINT, BIGINT, BOOLEAN) FROM anon;
REVOKE ALL ON FUNCTION public.configure_llm_integration_test_budget(BIGINT, BIGINT, BOOLEAN) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.configure_llm_integration_test_budget(BIGINT, BIGINT, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.reset_llm_integration_test_ledger() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_llm_integration_test_ledger() FROM anon;
REVOKE ALL ON FUNCTION public.reset_llm_integration_test_ledger() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.reset_llm_integration_test_ledger() TO service_role;

REVOKE ALL ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TEXT) TO service_role;
`;

writeFileSync(
  join(root, "supabase/migrations/20251128100016_phase7_integration_test_budget.sql"),
  header + authorize + "\n\n" + settle + "\n\n" + mark + "\n\n" + grants,
  "utf8",
);
console.log("Wrote 20251128100016_phase7_integration_test_budget.sql");