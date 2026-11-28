-- Phase 7.3 — atomic leased workflow persistence + stale recovery supersede

CREATE OR REPLACE FUNCTION public.persist_workflow_run_state(
  p_demo_session_id UUID,
  p_workflow_run_id UUID,
  p_state_json JSONB,
  p_status TEXT,
  p_persistence_mode TEXT,
  p_owner_token TEXT DEFAULT NULL,
  p_fencing_generation BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.workflow_runs%ROWTYPE;
  v_lease public.workflow_execution_leases%ROWTYPE;
  v_completed_at TIMESTAMPTZ;
BEGIN
  IF p_demo_session_id IS NULL OR p_workflow_run_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'session and workflow required');
  END IF;
  IF p_status IS NULL OR length(trim(p_status)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'status required');
  END IF;
  IF p_persistence_mode NOT IN ('leased', 'unleased') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'persistence_mode invalid');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_workflow_session:' || p_demo_session_id::TEXT));
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_workflow_run:' || p_workflow_run_id::TEXT));

  SELECT * INTO v_run
  FROM public.workflow_runs
  WHERE id = p_workflow_run_id
    AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Workflow run not found');
  END IF;

  IF v_run.status IN ('completed', 'failed', 'cancelled')
    AND p_status IS DISTINCT FROM v_run.status
  THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TERMINAL_IMMUTABLE', 'message', 'Terminal workflow state cannot be overwritten');
  END IF;

  SELECT * INTO v_lease
  FROM public.workflow_execution_leases
  WHERE demo_session_id = p_demo_session_id
    AND workflow_run_id = p_workflow_run_id
    AND released_at IS NULL
    AND expires_at >= NOW()
  ORDER BY acquired_at DESC
  LIMIT 1
  FOR UPDATE;

  IF p_persistence_mode = 'unleased' AND FOUND THEN
    IF NOT (
      (v_run.status = 'awaiting_confirmation' AND p_status IN ('completed', 'cancelled'))
      OR (v_run.status = 'awaiting_approval' AND p_status IN ('completed', 'failed', 'cancelled'))
    ) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'ACTIVE_LEASE_PRESENT',
        'message', 'Unleased persistence blocked while workflow execution lease is active'
      );
    END IF;
  END IF;

  IF p_persistence_mode = 'leased' THEN
    IF p_owner_token IS NULL OR length(trim(p_owner_token)) < 16 OR p_fencing_generation IS NULL OR p_fencing_generation < 1 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'LEASE_REQUIRED', 'message', 'Active lease identity required for leased persistence');
    END IF;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'LEASE_ABSENT', 'message', 'No active workflow lease');
    END IF;
    IF v_lease.owner_token IS DISTINCT FROM p_owner_token THEN
      RETURN jsonb_build_object('ok', false, 'code', 'LEASE_OWNER_MISMATCH', 'message', 'Lease owner mismatch');
    END IF;
    IF v_lease.fencing_generation IS DISTINCT FROM p_fencing_generation THEN
      RETURN jsonb_build_object('ok', false, 'code', 'FENCE_STALE', 'message', 'Workflow persistence fence is stale');
    END IF;
  END IF;

  v_completed_at := CASE
    WHEN p_status IN ('running', 'awaiting_clarification', 'awaiting_confirmation', 'awaiting_approval') THEN NULL
    ELSE NOW()
  END;

  UPDATE public.workflow_runs
  SET status = p_status,
      state_json = p_state_json,
      completed_at = COALESCE(v_completed_at, completed_at),
      updated_at = NOW()
  WHERE id = p_workflow_run_id
    AND demo_session_id = p_demo_session_id;

  RETURN jsonb_build_object('ok', true, 'code', 'PERSISTED', 'workflowStatus', p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.supersede_stale_recovery_workflows(
  p_demo_session_id UUID,
  p_disruption_id UUID,
  p_actor_workflow_run_id UUID,
  p_actor_owner_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lease public.workflow_execution_leases%ROWTYPE;
  v_row public.workflow_runs%ROWTYPE;
  v_count INTEGER := 0;
  v_state JSONB;
BEGIN
  IF p_actor_owner_token IS NULL OR length(trim(p_actor_owner_token)) < 16 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'actor_owner_token required');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_workflow_session:' || p_demo_session_id::TEXT));

  SELECT * INTO v_lease
  FROM public.workflow_execution_leases
  WHERE demo_session_id = p_demo_session_id
    AND workflow_run_id = p_actor_workflow_run_id
    AND released_at IS NULL
    AND expires_at >= NOW()
  FOR UPDATE;

  IF NOT FOUND OR v_lease.owner_token IS DISTINCT FROM p_actor_owner_token THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LEASE_OWNER_MISMATCH', 'message', 'Actor lease required to supersede stale runs');
  END IF;

  FOR v_row IN
    SELECT *
    FROM public.workflow_runs
    WHERE demo_session_id = p_demo_session_id
      AND workflow_type = 'recovery'
      AND status = 'running'
      AND id IS DISTINCT FROM p_actor_workflow_run_id
    FOR UPDATE
  LOOP
    v_state := v_row.state_json;
    IF NULLIF(v_state #>> '{disruptionId}', '') IS DISTINCT FROM p_disruption_id::TEXT THEN
      CONTINUE;
    END IF;
    v_state := v_state || jsonb_build_object(
      'status', 'failed',
      'stage', 'superseded',
      'failure', jsonb_build_object(
        'category', 'SUPERSEDED',
        'message', 'Superseded by a newer recovery analysis attempt'
      )
    );
    UPDATE public.workflow_runs
    SET status = 'failed',
        state_json = v_state,
        completed_at = NOW(),
        updated_at = NOW()
    WHERE id = v_row.id;
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'code', 'SUPERSEDED', 'count', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.persist_workflow_run_state(UUID, UUID, JSONB, TEXT, TEXT, TEXT, BIGINT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.persist_workflow_run_state(UUID, UUID, JSONB, TEXT, TEXT, TEXT, BIGINT) FROM anon;
REVOKE ALL ON FUNCTION public.persist_workflow_run_state(UUID, UUID, JSONB, TEXT, TEXT, TEXT, BIGINT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.persist_workflow_run_state(UUID, UUID, JSONB, TEXT, TEXT, TEXT, BIGINT) TO service_role;

REVOKE ALL ON FUNCTION public.supersede_stale_recovery_workflows(UUID, UUID, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.supersede_stale_recovery_workflows(UUID, UUID, UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.supersede_stale_recovery_workflows(UUID, UUID, UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.supersede_stale_recovery_workflows(UUID, UUID, UUID, TEXT) TO service_role;
