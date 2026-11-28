-- Phase 7.4 — integration-test budget namespace (same Supabase project; never touches judging ledger)

-- Remove superseded overloads so PostgREST resolves a single RPC signature.
DROP FUNCTION IF EXISTS public.authorize_llm_provider_request(
  UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER
);
DROP FUNCTION IF EXISTS public.settle_llm_provider_request(
  UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN
);
DROP FUNCTION IF EXISTS public.settle_llm_provider_request(
  UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN
);
DROP FUNCTION IF EXISTS public.mark_llm_provider_request_uncertain(UUID);
DROP FUNCTION IF EXISTS public.reconcile_llm_provider_request_uncertain(UUID, BIGINT);

ALTER TABLE public.provider_rate_events
  ADD COLUMN IF NOT EXISTS budget_key TEXT NOT NULL DEFAULT 'global';

ALTER TABLE public.provider_concurrency_leases
  ADD COLUMN IF NOT EXISTS budget_key TEXT NOT NULL DEFAULT 'global';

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
  WHERE budget_key = 'phase7_integration_test';

  DELETE FROM public.provider_rate_events
  WHERE budget_key = 'phase7_integration_test';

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

CREATE OR REPLACE FUNCTION public.authorize_llm_provider_request(
  p_request_id UUID,
  p_model_id TEXT,
  p_reserved_micro_usd BIGINT,
  p_demo_session_id UUID DEFAULT NULL,
  p_workflow_run_id UUID DEFAULT NULL,
  p_agent_role TEXT DEFAULT NULL,
  p_idempotency_scope TEXT DEFAULT NULL,
  p_global_rpm_limit INTEGER DEFAULT 50,
  p_max_concurrent INTEGER DEFAULT 3,
  p_lease_seconds INTEGER DEFAULT 120,
  p_budget_key TEXT DEFAULT 'global'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_budget public.llm_global_budget%ROWTYPE;
  v_window_start TIMESTAMPTZ;
  v_rpm INTEGER;
  v_active INTEGER;
  v_remaining BIGINT;
  v_existing public.llm_budget_reservations%ROWTYPE;
BEGIN
  IF p_request_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'request_id required');
  END IF;
  IF p_model_id IS NULL OR length(trim(p_model_id)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'model_id required');
  END IF;
  IF p_reserved_micro_usd IS NULL OR p_reserved_micro_usd < 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'reserved_micro_usd required');
  END IF;
  IF p_global_rpm_limit IS NULL OR p_global_rpm_limit < 1 OR p_global_rpm_limit > 120 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'global_rpm_limit out of range (1..120)');
  END IF;
  IF p_max_concurrent IS NULL OR p_max_concurrent < 1 OR p_max_concurrent > 10 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'max_concurrent out of range (1..10)');
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 30 OR p_lease_seconds > 300 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'lease_seconds out of range (30..300)');
  END IF;
  IF p_budget_key IS NULL OR p_budget_key NOT IN ('global', 'phase7_integration_test') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'budget_key invalid');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || p_budget_key));

  SELECT * INTO v_existing
  FROM public.llm_budget_reservations
  WHERE request_id = p_request_id
    AND budget_key = p_budget_key
  FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO v_budget FROM public.llm_global_budget WHERE budget_key = p_budget_key FOR UPDATE;
    IF NOT FOUND OR v_budget.configured IS NOT TRUE OR v_budget.live_enabled IS NOT TRUE THEN
      RETURN jsonb_build_object('ok', false, 'code', 'LIVE_DISABLED', 'message', 'Live LLM is not enabled in budget ledger');
    END IF;
    IF v_existing.model_id IS DISTINCT FROM p_model_id
       OR v_existing.reserved_micro_usd IS DISTINCT FROM p_reserved_micro_usd THEN
      RETURN jsonb_build_object('ok', false, 'code', 'AUTHORIZATION_PARAMETER_MISMATCH', 'message', 'Reservation parameters differ from request');
    END IF;
    IF v_existing.state = 'reserved' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'AUTHORIZATION_IN_FLIGHT',
        'message', 'Reservation already exists; cannot authorize a second provider dispatch',
        'requestId', v_existing.request_id
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'AUTHORIZATION_CONSUMED', 'message', 'Request already finalized');
  END IF;

  IF p_idempotency_scope IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.llm_budget_reservations
    WHERE idempotency_scope = p_idempotency_scope
      AND budget_key = p_budget_key
    FOR UPDATE;
    IF FOUND THEN
      IF v_existing.request_id IS DISTINCT FROM p_request_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'Duplicate authorization scope');
      END IF;
      SELECT * INTO v_budget FROM public.llm_global_budget WHERE budget_key = p_budget_key FOR UPDATE;
      IF NOT FOUND OR v_budget.configured IS NOT TRUE OR v_budget.live_enabled IS NOT TRUE THEN
        RETURN jsonb_build_object('ok', false, 'code', 'LIVE_DISABLED', 'message', 'Live LLM is not enabled in budget ledger');
      END IF;
      IF v_existing.model_id IS DISTINCT FROM p_model_id
         OR v_existing.reserved_micro_usd IS DISTINCT FROM p_reserved_micro_usd THEN
        RETURN jsonb_build_object('ok', false, 'code', 'AUTHORIZATION_PARAMETER_MISMATCH', 'message', 'Reservation parameters differ from request');
      END IF;
      IF v_existing.state = 'reserved' THEN
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'AUTHORIZATION_IN_FLIGHT',
          'message', 'Reservation already exists; cannot authorize a second provider dispatch',
          'requestId', v_existing.request_id
        );
      END IF;
      RETURN jsonb_build_object('ok', false, 'code', 'AUTHORIZATION_CONSUMED', 'message', 'Authorization scope already consumed');
    END IF;
  END IF;

  SELECT * INTO v_budget FROM public.llm_global_budget WHERE budget_key = p_budget_key FOR UPDATE;
  IF NOT FOUND OR v_budget.configured IS NOT TRUE OR v_budget.live_enabled IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LIVE_DISABLED', 'message', 'Live LLM is not enabled in budget ledger');
  END IF;

  v_remaining := v_budget.ceiling_micro_usd
    - v_budget.prior_spent_micro_usd
    - v_budget.settled_micro_usd
    - v_budget.uncertain_micro_usd
    - v_budget.reserved_micro_usd;

  IF v_remaining < p_reserved_micro_usd THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BUDGET_EXCEEDED', 'message', 'Global LLM budget allowance exhausted');
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_rpm
  FROM public.provider_rate_events
  WHERE recorded_at > (NOW() - INTERVAL '60 seconds')
    AND budget_key = p_budget_key;

  IF v_rpm >= p_global_rpm_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', 'Provider rate limit exceeded', 'retryAfterSeconds', 15);
  END IF;

  DELETE FROM public.provider_concurrency_leases
  WHERE released_at IS NULL AND expires_at < NOW();

  SELECT COUNT(*)::INTEGER INTO v_active
  FROM public.provider_concurrency_leases
  WHERE released_at IS NULL
    AND expires_at >= NOW()
    AND budget_key = p_budget_key;

  IF v_active >= p_max_concurrent THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PROVIDER_BUSY', 'message', 'Provider concurrency limit reached', 'retryAfterSeconds', 5);
  END IF;

  INSERT INTO public.llm_budget_reservations (
    request_id, budget_key, demo_session_id, workflow_run_id, agent_role, model_id,
    reserved_micro_usd, idempotency_scope, state
  ) VALUES (
    p_request_id, p_budget_key, p_demo_session_id, p_workflow_run_id, p_agent_role, p_model_id,
    p_reserved_micro_usd, p_idempotency_scope, 'reserved'
  );

  UPDATE public.llm_global_budget
  SET reserved_micro_usd = reserved_micro_usd + p_reserved_micro_usd,
      updated_at = NOW()
  WHERE budget_key = p_budget_key;

  INSERT INTO public.provider_rate_events (demo_session_id, budget_key)
  VALUES (p_demo_session_id, p_budget_key);

  INSERT INTO public.provider_concurrency_leases (lease_id, request_id, expires_at, budget_key)
  VALUES (gen_random_uuid(), p_request_id, NOW() + make_interval(secs => p_lease_seconds), p_budget_key);

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'AUTHORIZED',
    'requestId', p_request_id,
    'reservedMicroUsd', p_reserved_micro_usd,
    'remainingMicroUsd', v_remaining - p_reserved_micro_usd
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_llm_provider_request(
  p_request_id UUID,
  p_actual_micro_usd BIGINT,
  p_prompt_tokens INTEGER DEFAULT NULL,
  p_completion_tokens INTEGER DEFAULT NULL,
  p_total_tokens INTEGER DEFAULT NULL,
  p_provider_reported BOOLEAN DEFAULT FALSE,
  p_calculated_from_verified_pricing BOOLEAN DEFAULT FALSE,
  p_budget_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.llm_budget_reservations%ROWTYPE;
  v_bkey TEXT;
  v_budget public.llm_global_budget%ROWTYPE;
  v_charge BIGINT;
  v_over BIGINT := 0;
  v_estimate BIGINT;
BEGIN
  IF p_budget_key IS NOT NULL AND p_budget_key NOT IN ('global', 'phase7_integration_test') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'budget_key invalid');
  END IF;

  SELECT * INTO v_row FROM public.llm_budget_reservations WHERE request_id = p_request_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;

  v_bkey := v_row.budget_key;
  IF p_budget_key IS NOT NULL AND p_budget_key IS DISTINCT FROM v_bkey THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BUDGET_KEY_MISMATCH', 'message', 'Reservation budget does not match request');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || v_bkey));

  SELECT * INTO v_row FROM public.llm_budget_reservations WHERE request_id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;

  IF v_row.state = 'settled' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_SETTLED',
      'requestId', p_request_id,
      'chargedMicroUsd', v_row.settled_micro_usd
    );
  END IF;
  IF v_row.state = 'uncertain' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNCERTAIN_PENDING', 'message', 'Use reconcile_llm_provider_request_uncertain for uncertain reservations');
  END IF;
  IF v_row.state = 'released' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Reservation was released');
  END IF;
  IF v_row.state <> 'reserved' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Reservation not in reserved state');
  END IF;

  IF p_provider_reported IS TRUE AND p_calculated_from_verified_pricing IS TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Incompatible cost provenance flags');
  END IF;

  IF p_calculated_from_verified_pricing IS TRUE THEN
    IF p_actual_micro_usd IS NULL OR p_actual_micro_usd < 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Calculated actual_micro_usd required (non-negative)');
    END IF;
    v_charge := p_actual_micro_usd;
    IF v_charge > v_row.reserved_micro_usd THEN
      v_over := v_charge - v_row.reserved_micro_usd;
    END IF;

    UPDATE public.llm_budget_reservations
    SET state = 'settled',
        settled_micro_usd = v_charge,
        uncertain_micro_usd = 0,
        prompt_tokens = COALESCE(p_prompt_tokens, prompt_tokens),
        completion_tokens = COALESCE(p_completion_tokens, completion_tokens),
        total_tokens = COALESCE(p_total_tokens, total_tokens),
        provider_cost_micro_usd = NULL,
        calculated_verified_cost_micro_usd = v_charge,
        updated_at = NOW()
    WHERE request_id = p_request_id;

    UPDATE public.llm_global_budget
    SET reserved_micro_usd = reserved_micro_usd - v_row.reserved_micro_usd,
        settled_micro_usd = settled_micro_usd + v_charge,
        live_enabled = CASE WHEN v_over > 0 THEN FALSE ELSE live_enabled END,
        updated_at = NOW()
    WHERE budget_key = v_bkey
    RETURNING * INTO v_budget;

    UPDATE public.provider_concurrency_leases
    SET released_at = NOW()
    WHERE request_id = p_request_id AND released_at IS NULL;

    RETURN jsonb_build_object(
      'ok', true,
      'code', 'SETTLED',
      'requestId', p_request_id,
      'chargedMicroUsd', v_charge,
      'costProvenance', 'calculated',
      'overageMicroUsd', v_over,
      'liveEnabled', v_budget.live_enabled
    );
  END IF;

  IF p_provider_reported IS TRUE THEN
    IF p_actual_micro_usd IS NULL OR p_actual_micro_usd < 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Verified actual_micro_usd required (non-negative)');
    END IF;
    v_charge := p_actual_micro_usd;
    IF v_charge > v_row.reserved_micro_usd THEN
      v_over := v_charge - v_row.reserved_micro_usd;
    END IF;

    UPDATE public.llm_budget_reservations
    SET state = 'settled',
        settled_micro_usd = v_charge,
        uncertain_micro_usd = 0,
        prompt_tokens = COALESCE(p_prompt_tokens, prompt_tokens),
        completion_tokens = COALESCE(p_completion_tokens, completion_tokens),
        total_tokens = COALESCE(p_total_tokens, total_tokens),
        provider_cost_micro_usd = v_charge,
        updated_at = NOW()
    WHERE request_id = p_request_id;

    UPDATE public.llm_global_budget
    SET reserved_micro_usd = reserved_micro_usd - v_row.reserved_micro_usd,
        settled_micro_usd = settled_micro_usd + v_charge,
        live_enabled = CASE WHEN v_over > 0 THEN FALSE ELSE live_enabled END,
        updated_at = NOW()
    WHERE budget_key = v_bkey
    RETURNING * INTO v_budget;

    UPDATE public.provider_concurrency_leases
    SET released_at = NOW()
    WHERE request_id = p_request_id AND released_at IS NULL;

    RETURN jsonb_build_object(
      'ok', true,
      'code', 'SETTLED',
      'requestId', p_request_id,
      'chargedMicroUsd', v_charge,
      'overageMicroUsd', v_over,
      'liveEnabled', v_budget.live_enabled,
      'remainingMicroUsd',
        v_budget.ceiling_micro_usd
        - v_budget.prior_spent_micro_usd
        - v_budget.settled_micro_usd
        - v_budget.uncertain_micro_usd
        - v_budget.reserved_micro_usd
    );
  END IF;

  v_estimate := CASE
    WHEN p_actual_micro_usd IS NOT NULL AND p_actual_micro_usd >= 0 THEN p_actual_micro_usd
    ELSE NULL
  END;

  UPDATE public.llm_budget_reservations
  SET state = 'uncertain',
      settled_micro_usd = 0,
      uncertain_micro_usd = reserved_micro_usd,
      prompt_tokens = COALESCE(p_prompt_tokens, prompt_tokens),
      completion_tokens = COALESCE(p_completion_tokens, completion_tokens),
      total_tokens = COALESCE(p_total_tokens, total_tokens),
      estimated_cost_micro_usd = COALESCE(v_estimate, estimated_cost_micro_usd),
      updated_at = NOW()
  WHERE request_id = p_request_id;

  UPDATE public.llm_global_budget
  SET reserved_micro_usd = reserved_micro_usd - v_row.reserved_micro_usd,
      uncertain_micro_usd = uncertain_micro_usd + v_row.reserved_micro_usd,
      updated_at = NOW()
  WHERE budget_key = v_bkey;

  UPDATE public.provider_concurrency_leases
  SET released_at = NOW()
  WHERE request_id = p_request_id AND released_at IS NULL;

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'UNCERTAIN',
    'requestId', p_request_id,
    'heldMicroUsd', v_row.reserved_micro_usd,
    'note', 'Estimated usage recorded; full reservation retained until reconciliation'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_llm_provider_request_uncertain(
  p_request_id UUID,
  p_verified_micro_usd BIGINT,
  p_budget_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.llm_budget_reservations%ROWTYPE;
  v_budget public.llm_global_budget%ROWTYPE;
  v_bkey TEXT;
  v_over BIGINT := 0;
  v_charge BIGINT;
  v_released BIGINT;
BEGIN
  IF p_verified_micro_usd IS NULL OR p_verified_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'verified_micro_usd required (non-negative)');
  END IF;
  IF p_budget_key IS NOT NULL AND p_budget_key NOT IN ('global', 'phase7_integration_test') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'budget_key invalid');
  END IF;

  SELECT * INTO v_row FROM public.llm_budget_reservations WHERE request_id = p_request_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;

  v_bkey := v_row.budget_key;
  IF p_budget_key IS NOT NULL AND p_budget_key IS DISTINCT FROM v_bkey THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BUDGET_KEY_MISMATCH', 'message', 'Reservation budget does not match request');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || v_bkey));

  SELECT * INTO v_row FROM public.llm_budget_reservations WHERE request_id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;

  IF v_row.state = 'settled' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_SETTLED',
      'requestId', p_request_id,
      'chargedMicroUsd', v_row.settled_micro_usd
    );
  END IF;
  IF v_row.state <> 'uncertain' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Reservation is not uncertain');
  END IF;

  v_charge := p_verified_micro_usd;
  IF v_charge > v_row.uncertain_micro_usd THEN
    v_over := v_charge - v_row.uncertain_micro_usd;
  END IF;
  v_released := GREATEST(v_row.uncertain_micro_usd - v_charge, 0);

  UPDATE public.llm_budget_reservations
  SET state = 'settled',
      settled_micro_usd = v_charge,
      uncertain_micro_usd = 0,
      provider_cost_micro_usd = v_charge,
      updated_at = NOW()
  WHERE request_id = p_request_id;

  UPDATE public.llm_global_budget
  SET uncertain_micro_usd = uncertain_micro_usd - v_row.uncertain_micro_usd,
      settled_micro_usd = settled_micro_usd + v_charge,
      live_enabled = CASE WHEN v_over > 0 THEN FALSE ELSE live_enabled END,
      updated_at = NOW()
  WHERE budget_key = v_bkey
  RETURNING * INTO v_budget;

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'RECONCILED',
    'requestId', p_request_id,
    'chargedMicroUsd', v_charge,
    'releasedMicroUsd', v_released,
    'overageMicroUsd', v_over,
    'remainingMicroUsd',
      v_budget.ceiling_micro_usd
      - v_budget.prior_spent_micro_usd
      - v_budget.settled_micro_usd
      - v_budget.uncertain_micro_usd
      - v_budget.reserved_micro_usd
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_llm_provider_request_uncertain(
  p_request_id UUID,
  p_budget_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bkey TEXT;
  v_row public.llm_budget_reservations%ROWTYPE;
BEGIN
  IF p_budget_key IS NOT NULL AND p_budget_key NOT IN ('global', 'phase7_integration_test') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'budget_key invalid');
  END IF;

  SELECT * INTO v_row FROM public.llm_budget_reservations WHERE request_id = p_request_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;

  v_bkey := v_row.budget_key;
  IF p_budget_key IS NOT NULL AND p_budget_key IS DISTINCT FROM v_bkey THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BUDGET_KEY_MISMATCH', 'message', 'Reservation budget does not match request');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm:' || v_bkey));

  SELECT * INTO v_row FROM public.llm_budget_reservations WHERE request_id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Reservation not found');
  END IF;
  IF v_row.state = 'uncertain' THEN
    RETURN jsonb_build_object('ok', true, 'code', 'ALREADY_UNCERTAIN', 'requestId', p_request_id);
  END IF;
  IF v_row.state = 'settled' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Cannot mark settled reservation uncertain');
  END IF;
  IF v_row.state = 'released' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Reservation was released');
  END IF;
  IF v_row.state <> 'reserved' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Reservation not in reserved state');
  END IF;

  UPDATE public.llm_budget_reservations
  SET state = 'uncertain',
      settled_micro_usd = 0,
      uncertain_micro_usd = reserved_micro_usd,
      updated_at = NOW()
  WHERE request_id = p_request_id;

  UPDATE public.llm_global_budget
  SET reserved_micro_usd = reserved_micro_usd - v_row.reserved_micro_usd,
      uncertain_micro_usd = uncertain_micro_usd + v_row.reserved_micro_usd,
      updated_at = NOW()
  WHERE budget_key = v_bkey;

  UPDATE public.provider_concurrency_leases
  SET released_at = NOW()
  WHERE request_id = p_request_id AND released_at IS NULL;

  RETURN jsonb_build_object('ok', true, 'code', 'UNCERTAIN', 'requestId', p_request_id);
END;
$$;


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

DROP FUNCTION IF EXISTS public.reconcile_llm_provider_request_uncertain(UUID, BIGINT);

REVOKE ALL ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.mark_llm_provider_request_uncertain(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_llm_provider_request_uncertain(UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.mark_llm_provider_request_uncertain(UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.mark_llm_provider_request_uncertain(UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT, TEXT) TO service_role;
