-- Phase 7.1 — workflow execution leases + safe budget reconfiguration

CREATE TABLE IF NOT EXISTS workflow_execution_leases (
  lease_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  workflow_run_id UUID NOT NULL,
  workflow_type TEXT NOT NULL CHECK (workflow_type IN ('booking', 'recovery')),
  disruption_id UUID,
  owner_token TEXT NOT NULL,
  fencing_generation BIGINT NOT NULL DEFAULT 1,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  released_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_leases_one_active_per_session
  ON workflow_execution_leases (demo_session_id)
  WHERE released_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_leases_active_disruption
  ON workflow_execution_leases (demo_session_id, disruption_id)
  WHERE released_at IS NULL AND disruption_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_workflow_leases_run
  ON workflow_execution_leases (workflow_run_id)
  WHERE released_at IS NULL;

-- Preserve settled/reserved balances when operators adjust ceiling / prior offset.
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
DECLARE
  v_row public.llm_global_budget%ROWTYPE;
BEGIN
  IF p_ceiling_micro_usd IS NULL OR p_ceiling_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'ceiling required');
  END IF;
  IF p_prior_spent_micro_usd IS NULL OR p_prior_spent_micro_usd < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'prior_spent required');
  END IF;

  SELECT * INTO v_row FROM public.llm_global_budget WHERE budget_key = 'global' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Global budget row missing');
  END IF;

  IF v_row.reserved_micro_usd > 0 AND p_live_enabled IS TRUE AND v_row.live_enabled IS DISTINCT FROM TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RESERVATIONS_OPEN', 'message', 'Outstanding reservations block live enable');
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
  WHERE budget_key = 'global';

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'BUDGET_CONFIGURED',
    'note',
    'ceiling_micro_usd is a local protective cap; remaining allowance is ceiling - prior_spent - settled - uncertain - reserved (micro-USD)'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.acquire_workflow_execution_lease(
  p_demo_session_id UUID,
  p_workflow_run_id UUID,
  p_workflow_type TEXT,
  p_disruption_id UUID,
  p_owner_token TEXT,
  p_lease_seconds INTEGER,
  p_global_max_active INTEGER DEFAULT 8
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_active_global INTEGER;
  v_existing public.workflow_execution_leases%ROWTYPE;
  v_gen BIGINT;
  v_lease_secs INTEGER;
BEGIN
  IF p_owner_token IS NULL OR length(trim(p_owner_token)) < 16 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'owner_token required');
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 30 OR p_lease_seconds > 1800 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'lease_seconds out of range (30..1800)');
  END IF;
  IF p_global_max_active IS NULL OR p_global_max_active < 1 OR p_global_max_active > 64 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'global_max_active out of range (1..64)');
  END IF;
  IF p_workflow_type IS NULL OR p_workflow_type NOT IN ('booking', 'recovery') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'workflow_type invalid');
  END IF;

  v_lease_secs := GREATEST(p_lease_seconds, 30);

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_workflow_global'));
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_workflow_session:' || p_demo_session_id::TEXT));

  UPDATE public.workflow_execution_leases
  SET released_at = v_now
  WHERE released_at IS NULL AND expires_at < v_now;

  SELECT COUNT(*)::INTEGER INTO v_active_global
  FROM public.workflow_execution_leases
  WHERE released_at IS NULL AND expires_at >= v_now;

  SELECT * INTO v_existing
  FROM public.workflow_execution_leases
  WHERE demo_session_id = p_demo_session_id
    AND workflow_run_id = p_workflow_run_id
    AND released_at IS NULL
    AND expires_at >= v_now
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.owner_token IS DISTINCT FROM p_owner_token THEN
      RETURN jsonb_build_object('ok', false, 'code', 'LEASE_OWNER_MISMATCH', 'message', 'Active lease owned by another worker');
    END IF;
    UPDATE public.workflow_execution_leases
    SET expires_at = v_now + make_interval(secs => v_lease_secs),
        fencing_generation = fencing_generation + 1
    WHERE lease_id = v_existing.lease_id
    RETURNING fencing_generation INTO v_gen;

    RETURN jsonb_build_object('ok', true, 'code', 'LEASE_RENEWED', 'fencingGeneration', v_gen);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.workflow_execution_leases
    WHERE demo_session_id = p_demo_session_id
      AND released_at IS NULL
      AND expires_at >= v_now
      AND workflow_run_id IS DISTINCT FROM p_workflow_run_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKFLOW_BUSY', 'message', 'Another workflow is active for this session', 'retryAfterSeconds', 5);
  END IF;

  IF p_disruption_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.workflow_execution_leases
    WHERE demo_session_id = p_demo_session_id
      AND disruption_id = p_disruption_id
      AND released_at IS NULL
      AND expires_at >= v_now
      AND workflow_run_id IS DISTINCT FROM p_workflow_run_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_BUSY', 'message', 'Recovery already active for disruption', 'retryAfterSeconds', 5);
  END IF;

  IF v_active_global >= p_global_max_active THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKFLOW_BUSY', 'message', 'Global workflow capacity reached', 'retryAfterSeconds', 10);
  END IF;

  SELECT COALESCE(MAX(fencing_generation), 0) + 1 INTO v_gen
  FROM public.workflow_execution_leases
  WHERE demo_session_id = p_demo_session_id
    AND workflow_run_id = p_workflow_run_id;

  BEGIN
    INSERT INTO public.workflow_execution_leases (
      demo_session_id, workflow_run_id, workflow_type, disruption_id, owner_token, expires_at, fencing_generation
    ) VALUES (
      p_demo_session_id, p_workflow_run_id, p_workflow_type, p_disruption_id, p_owner_token,
      v_now + make_interval(secs => v_lease_secs), v_gen
    )
  RETURNING fencing_generation INTO v_gen;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'code', 'WORKFLOW_BUSY', 'message', 'Concurrent lease acquisition conflict', 'retryAfterSeconds', 2);
  END;

  RETURN jsonb_build_object('ok', true, 'code', 'LEASE_ACQUIRED', 'fencingGeneration', v_gen);
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_workflow_persistence_fence(
  p_demo_session_id UUID,
  p_workflow_run_id UUID,
  p_fencing_generation BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.workflow_execution_leases%ROWTYPE;
BEGIN
  IF p_fencing_generation IS NULL OR p_fencing_generation < 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'fencing_generation required');
  END IF;

  SELECT * INTO v_row
  FROM public.workflow_execution_leases
  WHERE demo_session_id = p_demo_session_id
    AND workflow_run_id = p_workflow_run_id
    AND released_at IS NULL
    AND expires_at >= NOW()
  ORDER BY acquired_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LEASE_ABSENT', 'message', 'No active workflow lease');
  END IF;

  IF v_row.fencing_generation IS DISTINCT FROM p_fencing_generation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FENCE_STALE', 'message', 'Workflow persistence fence is stale');
  END IF;

  RETURN jsonb_build_object('ok', true, 'code', 'FENCE_OK', 'fencingGeneration', v_row.fencing_generation);
END;
$$;

CREATE OR REPLACE FUNCTION public.release_workflow_execution_lease(
  p_demo_session_id UUID,
  p_workflow_run_id UUID,
  p_owner_token TEXT,
  p_fencing_generation BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  UPDATE public.workflow_execution_leases
  SET released_at = NOW()
  WHERE demo_session_id = p_demo_session_id
    AND workflow_run_id = p_workflow_run_id
    AND owner_token = p_owner_token
    AND fencing_generation = p_fencing_generation
    AND released_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated < 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LEASE_MISMATCH', 'message', 'Lease owner mismatch or stale fence');
  END IF;

  RETURN jsonb_build_object('ok', true, 'code', 'LEASE_RELEASED');
END;
$$;

ALTER TABLE workflow_execution_leases ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE workflow_execution_leases TO service_role;

REVOKE ALL ON FUNCTION public.acquire_workflow_execution_lease(UUID, UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.acquire_workflow_execution_lease(UUID, UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.acquire_workflow_execution_lease(UUID, UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_workflow_execution_lease(UUID, UUID, TEXT, UUID, TEXT, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.release_workflow_execution_lease(UUID, UUID, TEXT, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_workflow_execution_lease(UUID, UUID, TEXT, BIGINT) FROM anon;
REVOKE ALL ON FUNCTION public.release_workflow_execution_lease(UUID, UUID, TEXT, BIGINT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.release_workflow_execution_lease(UUID, UUID, TEXT, BIGINT) TO service_role;

REVOKE ALL ON FUNCTION public.assert_workflow_persistence_fence(UUID, UUID, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assert_workflow_persistence_fence(UUID, UUID, BIGINT) FROM anon;
REVOKE ALL ON FUNCTION public.assert_workflow_persistence_fence(UUID, UUID, BIGINT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.assert_workflow_persistence_fence(UUID, UUID, BIGINT) TO service_role;