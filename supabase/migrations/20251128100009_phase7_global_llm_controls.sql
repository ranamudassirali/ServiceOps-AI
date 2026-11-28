-- Phase 7 — global LiteLLM budget, atomic provider authorization, API abuse buckets, session integrity

-- ─── Global budget ledger (micro-USD fixed-point) ───────────────────────────

CREATE TABLE IF NOT EXISTS llm_global_budget (
  budget_key TEXT PRIMARY KEY DEFAULT 'global',
  ceiling_micro_usd BIGINT NOT NULL DEFAULT 0,
  prior_spent_micro_usd BIGINT NOT NULL DEFAULT 0,
  reserved_micro_usd BIGINT NOT NULL DEFAULT 0,
  settled_micro_usd BIGINT NOT NULL DEFAULT 0,
  uncertain_micro_usd BIGINT NOT NULL DEFAULT 0,
  live_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  configured BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT llm_global_budget_nonnegative CHECK (
    ceiling_micro_usd >= 0
    AND prior_spent_micro_usd >= 0
    AND reserved_micro_usd >= 0
    AND settled_micro_usd >= 0
    AND uncertain_micro_usd >= 0
  )
);

INSERT INTO llm_global_budget (budget_key)
VALUES ('global')
ON CONFLICT (budget_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS llm_budget_reservations (
  request_id UUID PRIMARY KEY,
  budget_key TEXT NOT NULL DEFAULT 'global' REFERENCES llm_global_budget (budget_key),
  demo_session_id UUID REFERENCES demo_sessions (id) ON DELETE SET NULL,
  workflow_run_id UUID,
  agent_role TEXT,
  model_id TEXT NOT NULL,
  reserved_micro_usd BIGINT NOT NULL,
  settled_micro_usd BIGINT NOT NULL DEFAULT 0,
  uncertain_micro_usd BIGINT NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'reserved'
    CHECK (state IN ('reserved', 'settled', 'released', 'uncertain')),
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  provider_cost_micro_usd BIGINT,
  calculated_verified_cost_micro_usd BIGINT,
  estimated_cost_micro_usd BIGINT,
  idempotency_scope TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT llm_budget_reservations_accounting CHECK (
    reserved_micro_usd >= 0
    AND settled_micro_usd >= 0
    AND uncertain_micro_usd >= 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_llm_budget_reservations_idempotency
  ON llm_budget_reservations (idempotency_scope)
  WHERE idempotency_scope IS NOT NULL;

CREATE TABLE IF NOT EXISTS provider_concurrency_leases (
  lease_id UUID PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES llm_budget_reservations (request_id) ON DELETE CASCADE,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  released_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_provider_concurrency_active
  ON provider_concurrency_leases (expires_at)
  WHERE released_at IS NULL;

-- Make provider rate events global (nullable session); keep insert for audit
ALTER TABLE provider_rate_events
  ALTER COLUMN demo_session_id DROP NOT NULL;

ALTER TABLE provider_rate_events
  DROP CONSTRAINT IF EXISTS provider_rate_events_demo_session_id_fkey;

ALTER TABLE provider_rate_events
  ADD CONSTRAINT provider_rate_events_demo_session_id_fkey
  FOREIGN KEY (demo_session_id) REFERENCES demo_sessions (id) ON DELETE SET NULL;

ALTER TABLE provider_rate_events
  ALTER COLUMN recorded_at SET DEFAULT NOW();

CREATE TABLE IF NOT EXISTS api_rate_buckets (
  bucket_key TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_key, window_start)
);

-- ─── Cross-session integrity (composite FK helpers via trigger) ──────────────

CREATE OR REPLACE FUNCTION public.enforce_appointment_session_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_customer_session UUID;
  v_tech_session UUID;
  v_service_session UUID;
BEGIN
  SELECT demo_session_id INTO v_customer_session FROM public.customers WHERE id = NEW.customer_id;
  IF v_customer_session IS DISTINCT FROM NEW.demo_session_id THEN
    RAISE EXCEPTION 'APPOINTMENT_CUSTOMER_SESSION_MISMATCH' USING ERRCODE = '23514';
  END IF;
  SELECT demo_session_id INTO v_tech_session FROM public.technicians WHERE id = NEW.technician_id;
  IF v_tech_session IS DISTINCT FROM NEW.demo_session_id THEN
    RAISE EXCEPTION 'APPOINTMENT_TECH_SESSION_MISMATCH' USING ERRCODE = '23514';
  END IF;
  SELECT demo_session_id INTO v_service_session FROM public.services WHERE id = NEW.service_id;
  IF v_service_session IS DISTINCT FROM NEW.demo_session_id THEN
    RAISE EXCEPTION 'APPOINTMENT_SERVICE_SESSION_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_session_consistency ON public.appointments;
CREATE TRIGGER trg_appointments_session_consistency
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_appointment_session_consistency();

CREATE OR REPLACE FUNCTION public.enforce_service_request_session_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_customer_session UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT demo_session_id INTO v_customer_session FROM public.customers WHERE id = NEW.customer_id;
    IF v_customer_session IS DISTINCT FROM NEW.demo_session_id THEN
      RAISE EXCEPTION 'SERVICE_REQUEST_CUSTOMER_SESSION_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_requests_session_consistency ON public.service_requests;
CREATE TRIGGER trg_service_requests_session_consistency
  BEFORE INSERT OR UPDATE ON public.service_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_service_request_session_consistency();

-- ─── Configure global budget (operator / startup; not public) ───────────────

CREATE OR REPLACE FUNCTION public.configure_llm_global_budget(
  p_ceiling_micro_usd BIGINT,
  p_prior_spent_micro_usd BIGINT,
  p_live_enabled BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_ceiling_micro_usd IS NULL OR p_ceiling_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'ceiling required');
  END IF;
  IF p_prior_spent_micro_usd IS NULL OR p_prior_spent_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'prior_spent required');
  END IF;

  UPDATE public.llm_global_budget
  SET ceiling_micro_usd = p_ceiling_micro_usd,
      prior_spent_micro_usd = p_prior_spent_micro_usd,
      live_enabled = COALESCE(p_live_enabled, FALSE),
      configured = TRUE,
      updated_at = NOW()
  WHERE budget_key = 'global';

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'BUDGET_CONFIGURED',
    'note',
    'ceiling_micro_usd is a local protective cap; remaining allowance is ceiling - prior_spent - settled - uncertain - reserved (micro-USD)'
  );
END;
$$;

-- ─── API rate limit (durable windows) ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.check_api_rate_limit(
  p_bucket TEXT,
  p_limit INTEGER,
  p_window_seconds INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_window_start TIMESTAMPTZ;
  v_count INTEGER;
BEGIN
  IF p_bucket IS NULL OR length(trim(p_bucket)) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'bucket required');
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'limit/window required');
  END IF;

  v_window_start := to_timestamp(
    floor(extract(epoch FROM v_now) / p_window_seconds) * p_window_seconds
  );

  INSERT INTO public.api_rate_buckets (bucket_key, window_start, hit_count)
  VALUES (p_bucket, v_window_start, 1)
  ON CONFLICT (bucket_key, window_start)
  DO UPDATE SET hit_count = public.api_rate_buckets.hit_count + 1
  RETURNING hit_count INTO v_count;

  IF v_count > p_limit THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'RATE_LIMITED',
      'message', 'Too many requests',
      'retryAfterSeconds', p_window_seconds
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'code', 'ALLOWED', 'remaining', GREATEST(p_limit - v_count, 0));
END;
$$;

-- ─── Authorize / settle provider requests (atomic) ──────────────────────────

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
  p_lease_seconds INTEGER DEFAULT 120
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

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm_global'));

  SELECT * INTO v_existing
  FROM public.llm_budget_reservations
  WHERE request_id = p_request_id
  FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO v_budget FROM public.llm_global_budget WHERE budget_key = 'global' FOR UPDATE;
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
    FOR UPDATE;
    IF FOUND THEN
      IF v_existing.request_id IS DISTINCT FROM p_request_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'Duplicate authorization scope');
      END IF;
      SELECT * INTO v_budget FROM public.llm_global_budget WHERE budget_key = 'global' FOR UPDATE;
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

  SELECT * INTO v_budget FROM public.llm_global_budget WHERE budget_key = 'global' FOR UPDATE;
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
  WHERE recorded_at > (NOW() - INTERVAL '60 seconds');

  IF v_rpm >= p_global_rpm_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', 'Provider rate limit exceeded', 'retryAfterSeconds', 15);
  END IF;

  DELETE FROM public.provider_concurrency_leases
  WHERE released_at IS NULL AND expires_at < NOW();

  SELECT COUNT(*)::INTEGER INTO v_active
  FROM public.provider_concurrency_leases
  WHERE released_at IS NULL AND expires_at >= NOW();

  IF v_active >= p_max_concurrent THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PROVIDER_BUSY', 'message', 'Provider concurrency limit reached', 'retryAfterSeconds', 5);
  END IF;

  INSERT INTO public.llm_budget_reservations (
    request_id, demo_session_id, workflow_run_id, agent_role, model_id,
    reserved_micro_usd, idempotency_scope, state
  ) VALUES (
    p_request_id, p_demo_session_id, p_workflow_run_id, p_agent_role, p_model_id,
    p_reserved_micro_usd, p_idempotency_scope, 'reserved'
  );

  UPDATE public.llm_global_budget
  SET reserved_micro_usd = reserved_micro_usd + p_reserved_micro_usd,
      updated_at = NOW()
  WHERE budget_key = 'global';

  INSERT INTO public.provider_rate_events (demo_session_id)
  VALUES (p_demo_session_id);

  INSERT INTO public.provider_concurrency_leases (lease_id, request_id, expires_at)
  VALUES (gen_random_uuid(), p_request_id, NOW() + make_interval(secs => p_lease_seconds));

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
  p_calculated_from_verified_pricing BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.llm_budget_reservations%ROWTYPE;
  v_budget public.llm_global_budget%ROWTYPE;
  v_charge BIGINT;
  v_over BIGINT := 0;
  v_estimate BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm_global'));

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
    WHERE budget_key = 'global'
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
    WHERE budget_key = 'global'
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
  WHERE budget_key = 'global';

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
  p_verified_micro_usd BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.llm_budget_reservations%ROWTYPE;
  v_budget public.llm_global_budget%ROWTYPE;
  v_over BIGINT := 0;
  v_charge BIGINT;
  v_released BIGINT;
BEGIN
  IF p_verified_micro_usd IS NULL OR p_verified_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'verified_micro_usd required (non-negative)');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm_global'));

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
  WHERE budget_key = 'global'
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
  p_request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.llm_budget_reservations%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_llm_global'));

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
  WHERE budget_key = 'global';

  UPDATE public.provider_concurrency_leases
  SET released_at = NOW()
  WHERE request_id = p_request_id AND released_at IS NULL;

  RETURN jsonb_build_object('ok', true, 'code', 'UNCERTAIN', 'requestId', p_request_id);
END;
$$;

ALTER TABLE llm_global_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_budget_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_concurrency_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_rate_buckets ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON TABLE llm_global_budget TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE llm_budget_reservations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE provider_concurrency_leases TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE api_rate_buckets TO service_role;

REVOKE ALL ON FUNCTION public.configure_llm_global_budget(BIGINT, BIGINT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.configure_llm_global_budget(BIGINT, BIGINT, BOOLEAN) FROM anon;
REVOKE ALL ON FUNCTION public.configure_llm_global_budget(BIGINT, BIGINT, BOOLEAN) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.configure_llm_global_budget(BIGINT, BIGINT, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.check_api_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_api_rate_limit(TEXT, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.check_api_rate_limit(TEXT, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.check_api_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_llm_provider_request(UUID, TEXT, BIGINT, UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN) FROM anon;
REVOKE ALL ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.settle_llm_provider_request(UUID, BIGINT, INTEGER, INTEGER, INTEGER, BOOLEAN, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.mark_llm_provider_request_uncertain(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_llm_provider_request_uncertain(UUID) FROM anon;
REVOKE ALL ON FUNCTION public.mark_llm_provider_request_uncertain(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.mark_llm_provider_request_uncertain(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT) FROM anon;
REVOKE ALL ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_llm_provider_request_uncertain(UUID, BIGINT) TO service_role;
