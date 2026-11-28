-- Phase 5 hardening — atomic validate-then-mutate recovery RPC (manual apply after 20251128100006)
-- PL/pgSQL uses nested BEGIN/EXCEPTION subtransactions (not SAVEPOINT).

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb;

DROP INDEX IF EXISTS public.idx_notifications_recovery_entity_unique;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_recovery_execution_unique
  ON notifications (demo_session_id, ((metadata_json ->> 'recoveryExecutionKey')))
  WHERE related_entity_type = 'recovery_reschedule'
    AND status IN ('simulated_queued', 'simulated_sent')
    AND (metadata_json ->> 'recoveryExecutionKey') IS NOT NULL;

CREATE OR REPLACE FUNCTION public.apply_recovery_plan_transactional(
  p_demo_session_id UUID,
  p_workflow_run_id UUID,
  p_recovery_plan_id UUID,
  p_approval_id UUID,
  p_idempotency_key TEXT,
  p_plan_version INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_run public.workflow_runs%ROWTYPE;
  v_plan public.recovery_plans%ROWTYPE;
  v_approval public.approvals%ROWTYPE;
  v_disruption public.disruptions%ROWTYPE;
  v_state JSONB;
  v_assignments JSONB;
  v_baseline JSONB;
  v_supervisor JSONB;
  v_applied INTEGER := 0;
  v_unresolved_count INTEGER := 0;
  v_notifications INTEGER := 0;
  v_tz TEXT := 'America/Chicago';
  v_now TIMESTAMPTZ := NOW();
  v_item RECORD;
  v_appt public.appointments%ROWTYPE;
  v_tech public.technicians%ROWTYPE;
  v_service public.services%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_skill_ok BOOLEAN;
  v_shift_ok BOOLEAN;
  v_disruption_active BOOLEAN;
  v_daily_jobs INTEGER;
  v_db_conflict BOOLEAN;
  v_duration_minutes INTEGER;
  v_dow SMALLINT;
  v_slot_local_date DATE;
  v_start_local TIME;
  v_end_local TIME;
  v_bline JSONB;
  v_plan_workflow_id UUID;
  v_dup_count INTEGER;
  v_supervisor_decision TEXT;
  v_assign_len INTEGER;
  v_row_count INTEGER;
  v_lock_id UUID;
  v_disruption_until TIMESTAMPTZ;
  v_selected_plan_id UUID;
  v_approved_plan_version INTEGER;
  v_execution_run_key TEXT;
  v_execution_key TEXT;
  v_baseline_key TEXT;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'idempotency_key required (min 8 chars)');
  END IF;

  IF p_plan_version IS NULL OR p_plan_version < 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'plan_version required');
  END IF;

  SELECT * INTO v_run
  FROM public.workflow_runs
  WHERE id = p_workflow_run_id
    AND demo_session_id = p_demo_session_id
    AND workflow_type = 'recovery'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Recovery workflow run not found for session');
  END IF;

  v_state := v_run.state_json;

  v_selected_plan_id := NULLIF(v_state #>> '{selectedPlanId}', '')::UUID;
  IF v_selected_plan_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKFLOW_BINDING_REQUIRED', 'message', 'Workflow selectedPlanId required before apply');
  END IF;

  IF v_selected_plan_id IS DISTINCT FROM p_recovery_plan_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_SELECTION_MISMATCH', 'message', 'Workflow selected plan does not match apply request');
  END IF;

  v_approved_plan_version := NULLIF(v_state #>> '{approvedPlanVersion}', '')::INTEGER;
  IF v_approved_plan_version IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKFLOW_BINDING_REQUIRED', 'message', 'Workflow approvedPlanVersion required before apply');
  END IF;

  IF v_approved_plan_version IS DISTINCT FROM p_plan_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_APPROVAL', 'message', 'Approval does not match requested plan version');
  END IF;

  IF v_run.status = 'completed' AND COALESCE((v_state #>> '{execution,applied}')::BOOLEAN, FALSE) IS TRUE THEN
    IF COALESCE(NULLIF(v_state #>> '{execution,recoveryPlanId}', '')::UUID, v_selected_plan_id) IS DISTINCT FROM p_recovery_plan_id
       OR COALESCE(NULLIF(v_state #>> '{execution,approvedPlanVersion}', '')::INTEGER, v_approved_plan_version) IS DISTINCT FROM p_plan_version
    THEN
      RETURN jsonb_build_object('ok', false, 'code', 'REPLAY_MISMATCH', 'message', 'Completed workflow execution does not match requested plan replay');
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_APPLIED',
      'workflowStatus', 'completed',
      'applied', COALESCE((v_state #>> '{execution,appliedCount}')::INTEGER, 0),
      'unresolved', COALESCE((v_state #>> '{execution,unresolvedCount}')::INTEGER, 0)
    );
  END IF;

  IF v_run.status <> 'awaiting_approval' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Workflow is not awaiting manager approval');
  END IF;

  SELECT * INTO v_approval
  FROM public.approvals
  WHERE id = p_approval_id
    AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Approval not found in session');
  END IF;

  IF v_approval.status <> 'approved' OR v_approval.subject_type <> 'recovery_plan' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'APPROVAL_REQUIRED', 'message', 'Approved recovery_plan approval required');
  END IF;

  SELECT * INTO v_plan
  FROM public.recovery_plans
  WHERE id = p_recovery_plan_id
    AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Recovery plan not found in session');
  END IF;

  IF v_approval.subject_id <> v_plan.id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'APPROVAL_MISMATCH', 'message', 'Approval does not match recovery plan');
  END IF;

  IF v_plan.plan_version IS DISTINCT FROM p_plan_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_PLAN', 'message', 'Recovery plan version no longer current');
  END IF;

  IF v_plan.status IN ('applied', 'partial', 'rejected') THEN
    IF v_plan.status = 'applied' OR v_plan.status = 'partial' THEN
      IF v_plan.id IS DISTINCT FROM p_recovery_plan_id OR v_plan.plan_version IS DISTINCT FROM p_plan_version THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REPLAY_MISMATCH', 'message', 'Applied plan row does not match requested replay');
      END IF;
      RETURN jsonb_build_object('ok', true, 'code', 'ALREADY_APPLIED', 'workflowStatus', v_run.status);
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_INELIGIBLE', 'message', 'Recovery plan is not eligible for apply');
  END IF;

  v_plan_workflow_id := v_plan.workflow_run_id;
  IF v_plan_workflow_id IS NULL THEN
    v_plan_workflow_id := NULLIF(v_plan.plan_json ->> 'workflowRunId', '')::UUID;
  END IF;

  IF v_plan_workflow_id IS DISTINCT FROM p_workflow_run_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_WORKFLOW_MISMATCH', 'message', 'Recovery plan workflow_run_id does not match request');
  END IF;

  v_supervisor := COALESCE(v_plan.supervisor_json, v_plan.validation_json, '{}'::jsonb);
  v_supervisor_decision := COALESCE(v_supervisor ->> 'decision', '');
  IF v_supervisor_decision <> 'accept' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SUPERVISOR_REJECTED', 'message', 'Supervisor must accept plan before apply');
  END IF;

  SELECT * INTO v_disruption
  FROM public.disruptions
  WHERE id = v_plan.disruption_id
    AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_disruption.status NOT IN ('active', 'resolved') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_SCOPE', 'message', 'Disruption not found or ineligible');
  END IF;

  v_disruption_until := COALESCE(v_disruption.unavailable_until, TIMESTAMPTZ '2099-12-31T23:59:59Z');

  v_assignments := v_plan.plan_json -> 'assignments';
  v_baseline := v_plan.plan_json -> 'baseline';

  IF v_assignments IS NULL OR jsonb_typeof(v_assignments) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Plan has no assignments array');
  END IF;

  IF v_baseline IS NULL OR jsonb_typeof(v_baseline) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Plan has no planning baseline');
  END IF;

  v_execution_run_key := p_recovery_plan_id::TEXT || ':' || p_workflow_run_id::TEXT || ':' || p_plan_version::TEXT;

  -- Session-private temp staging in pg_temp (connection-scoped; safe under SECURITY DEFINER + pinned search_path).
  DROP TABLE IF EXISTS pg_temp.recovery_apply_rows;
  CREATE TEMP TABLE pg_temp.recovery_apply_rows (
    ord INTEGER NOT NULL,
    appointment_id UUID NOT NULL,
    from_technician_id UUID,
    to_technician_id UUID,
    new_start TIMESTAMPTZ,
    new_end TIMESTAMPTZ,
    unresolved BOOLEAN NOT NULL DEFAULT FALSE,
    apply_change BOOLEAN NOT NULL DEFAULT FALSE,
    execution_key TEXT,
    PRIMARY KEY (appointment_id)
  ) ON COMMIT DROP;

  v_assign_len := jsonb_array_length(v_assignments);

  BEGIN
    INSERT INTO pg_temp.recovery_apply_rows (
      ord, appointment_id, from_technician_id, to_technician_id, new_start, new_end, unresolved, apply_change, execution_key
    )
    SELECT
      ordinality::INTEGER,
      NULLIF(elem ->> 'appointmentId', '')::UUID,
      NULLIF(elem ->> 'fromTechnicianId', '')::UUID,
      NULLIF(elem ->> 'toTechnicianId', '')::UUID,
      NULLIF(elem ->> 'newStart', '')::TIMESTAMPTZ,
      NULLIF(elem ->> 'newEnd', '')::TIMESTAMPTZ,
      COALESCE((elem ->> 'unresolved')::BOOLEAN, FALSE),
      FALSE,
      NULL
    FROM jsonb_array_elements(v_assignments) WITH ORDINALITY AS t(elem, ordinality);
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_APPOINTMENT', 'message', 'Duplicate appointment in plan assignments');
  END;

  SELECT COUNT(*)::INTEGER INTO v_dup_count FROM pg_temp.recovery_apply_rows;
  IF v_dup_count <> v_assign_len THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE_APPOINTMENT', 'message', 'Duplicate appointment in plan assignments');
  END IF;

  IF EXISTS (SELECT 1 FROM pg_temp.recovery_apply_rows WHERE appointment_id IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Assignment missing appointmentId');
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_temp.recovery_apply_rows r
    WHERE NOT (v_baseline ? r.appointment_id::TEXT)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AFFECTED_SET_MISMATCH', 'message', 'Assignment not in affected baseline');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(v_baseline) AS bkey(key)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_temp.recovery_apply_rows r WHERE r.appointment_id::TEXT = bkey.key
    )
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AFFECTED_SET_MISMATCH', 'message', 'Baseline affected appointment missing from assignments');
  END IF;

  UPDATE pg_temp.recovery_apply_rows r
  SET
    apply_change = NOT r.unresolved AND r.to_technician_id IS NOT NULL,
    execution_key = v_execution_run_key || ':' || r.appointment_id::TEXT
  WHERE TRUE;

  IF EXISTS (
    SELECT 1
    FROM public.appointments a
    WHERE a.demo_session_id = p_demo_session_id
      AND a.technician_id = v_disruption.technician_id
      AND a.status IN ('scheduled', 'confirmed', 'in_progress')
      AND a.scheduled_start < v_disruption_until
      AND a.scheduled_end > v_disruption.unavailable_from
      AND NOT (v_baseline ? a.id::TEXT)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AFFECTED_SET_MISMATCH', 'message', 'Eligible affected appointment missing from baseline');
  END IF;

  -- Verify baseline against live disruption window (authoritative affected set).
  FOR v_baseline_key, v_bline IN SELECT key, value FROM jsonb_each(v_baseline)
  LOOP
    SELECT * INTO v_appt
    FROM public.appointments
    WHERE id = v_baseline_key::UUID
      AND demo_session_id = p_demo_session_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'APPOINTMENT_SCOPE', 'message', 'Baseline appointment not in session');
    END IF;

    IF v_appt.technician_id IS DISTINCT FROM v_disruption.technician_id THEN
      RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_AFFECTED', 'message', 'Baseline appointment not assigned to disrupted technician');
    END IF;

    IF v_appt.technician_id IS DISTINCT FROM (v_bline ->> 'technicianId')::UUID THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Baseline technician does not match appointment');
    END IF;

    IF v_bline ->> 'status' IS NULL OR length(trim(v_bline ->> 'status')) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Baseline missing appointment status');
    END IF;

    IF v_appt.status::TEXT IS DISTINCT FROM v_bline ->> 'status' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Baseline status does not match appointment');
    END IF;

    IF NOT (
      v_appt.scheduled_start < v_disruption_until
      AND v_appt.scheduled_end > v_disruption.unavailable_from
    ) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_AFFECTED', 'message', 'Baseline appointment does not overlap disruption window');
    END IF;

    IF v_appt.status NOT IN ('scheduled', 'confirmed', 'in_progress') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_AFFECTED', 'message', 'Baseline appointment status not eligible for recovery');
    END IF;
  END LOOP;

  IF v_disruption.status NOT IN ('active', 'resolved') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_SCOPE', 'message', 'Disruption changed before apply');
  END IF;

  FOR v_lock_id IN
    SELECT tech_id
    FROM (
      SELECT v_disruption.technician_id AS tech_id
      UNION
      SELECT DISTINCT r.to_technician_id AS tech_id
      FROM pg_temp.recovery_apply_rows r
      WHERE r.apply_change AND r.to_technician_id IS NOT NULL
    ) techs
    WHERE tech_id IS NOT NULL
    ORDER BY tech_id
  LOOP
    PERFORM t.id
    FROM public.technicians t
    WHERE t.id = v_lock_id
      AND t.demo_session_id = p_demo_session_id
    FOR UPDATE;
  END LOOP;

  FOR v_item IN
    SELECT * FROM pg_temp.recovery_apply_rows ORDER BY appointment_id
  LOOP
    SELECT * INTO v_appt
    FROM public.appointments
    WHERE id = v_item.appointment_id
      AND demo_session_id = p_demo_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'APPOINTMENT_SCOPE', 'message', 'Appointment not in session');
    END IF;

    v_bline := v_baseline -> v_item.appointment_id::TEXT;

    IF (v_bline ->> 'technicianId')::UUID IS DISTINCT FROM v_item.from_technician_id THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'fromTechnicianId does not match baseline');
    END IF;

    IF v_appt.technician_id IS DISTINCT FROM v_disruption.technician_id THEN
      RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_AFFECTED', 'message', 'Appointment no longer on disrupted technician');
    END IF;

    IF NOT (
      v_appt.scheduled_start < v_disruption_until
      AND v_appt.scheduled_end > v_disruption.unavailable_from
    ) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_AFFECTED', 'message', 'Appointment outside disruption window');
    END IF;

    IF v_appt.status IN ('completed', 'cancelled') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'APPOINTMENT_STATE', 'message', 'Appointment no longer eligible');
    END IF;

    IF v_appt.status = 'in_progress' AND v_item.apply_change IS TRUE THEN
      RETURN jsonb_build_object('ok', false, 'code', 'IN_PROGRESS_PROTECTED', 'message', 'In-progress appointments cannot be auto-reassigned');
    END IF;

    IF v_item.unresolved OR NOT v_item.apply_change THEN
      IF v_appt.technician_id IS DISTINCT FROM (v_bline ->> 'technicianId')::UUID
         OR v_appt.scheduled_start IS DISTINCT FROM (v_bline ->> 'start')::TIMESTAMPTZ
         OR v_appt.scheduled_end IS DISTINCT FROM (v_bline ->> 'end')::TIMESTAMPTZ
         OR v_appt.status::TEXT IS DISTINCT FROM v_bline ->> 'status'
      THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STALE_APPOINTMENT', 'message', 'Appointment state changed since planning');
      END IF;
      v_unresolved_count := v_unresolved_count + 1;
      CONTINUE;
    END IF;

    IF v_appt.technician_id IS DISTINCT FROM (v_bline ->> 'technicianId')::UUID
       OR v_appt.scheduled_start IS DISTINCT FROM (v_bline ->> 'start')::TIMESTAMPTZ
       OR v_appt.scheduled_end IS DISTINCT FROM (v_bline ->> 'end')::TIMESTAMPTZ
       OR v_appt.status::TEXT IS DISTINCT FROM v_bline ->> 'status'
    THEN
      RETURN jsonb_build_object('ok', false, 'code', 'STALE_APPOINTMENT', 'message', 'Appointment state changed since planning');
    END IF;

    IF v_item.new_start IS NULL OR v_item.new_end IS NULL OR v_item.new_end <= v_item.new_start THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SLOT', 'message', 'Invalid reassignment slot');
    END IF;

    IF v_item.new_start < v_now THEN
      RETURN jsonb_build_object('ok', false, 'code', 'PAST_APPOINTMENT', 'message', 'Replacement slot is in the past');
    END IF;

    SELECT * INTO v_service FROM public.services
    WHERE id = v_appt.service_id AND demo_session_id = p_demo_session_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SERVICE_SCOPE', 'message', 'Service missing for appointment');
    END IF;

    v_duration_minutes := v_service.duration_minutes;
    IF EXTRACT(EPOCH FROM (v_item.new_end - v_item.new_start))::INTEGER <> v_duration_minutes * 60 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DURATION', 'message', 'Slot duration does not match service catalogue');
    END IF;

    SELECT * INTO v_tech FROM public.technicians
    WHERE id = v_item.to_technician_id AND demo_session_id = p_demo_session_id;

    IF NOT FOUND OR v_tech.status <> 'active' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TECH_INACTIVE', 'message', 'Replacement technician not active');
    END IF;

    IF cardinality(v_service.required_skills) > 0 THEN
      SELECT NOT EXISTS (
        SELECT 1 FROM unnest(v_service.required_skills) req(skill)
        WHERE NOT EXISTS (
          SELECT 1 FROM public.technician_skills ts
          WHERE ts.technician_id = v_item.to_technician_id
            AND ts.demo_session_id = p_demo_session_id
            AND ts.skill_code = req.skill
        )
      ) INTO v_skill_ok;
    ELSE
      v_skill_ok := TRUE;
    END IF;

    IF NOT v_skill_ok THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SKILL_MISMATCH', 'message', 'Technician lacks required skills');
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.disruptions d
      WHERE d.demo_session_id = p_demo_session_id
        AND d.technician_id = v_item.to_technician_id
        AND d.status = 'active'
        AND tstzrange(d.unavailable_from, COALESCE(d.unavailable_until, v_item.new_end + interval '1 day'), '[)')
          && tstzrange(v_item.new_start, v_item.new_end, '[)')
    ) INTO v_disruption_active;

    IF v_disruption_active THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TECH_UNAVAILABLE', 'message', 'Replacement technician disrupted');
    END IF;

    v_dow := EXTRACT(DOW FROM (v_item.new_start AT TIME ZONE v_tz))::SMALLINT;
    v_slot_local_date := (v_item.new_start AT TIME ZONE v_tz)::DATE;
    v_start_local := (v_item.new_start AT TIME ZONE v_tz)::TIME;
    v_end_local := (v_item.new_end AT TIME ZONE v_tz)::TIME;

    SELECT EXISTS (
      SELECT 1 FROM public.technician_shifts sh
      WHERE sh.technician_id = v_item.to_technician_id
        AND sh.demo_session_id = p_demo_session_id
        AND sh.day_of_week = v_dow
        AND v_start_local >= sh.shift_start_local
        AND v_end_local <= sh.shift_end_local
        AND (sh.effective_from IS NULL OR v_slot_local_date >= sh.effective_from)
        AND (sh.effective_to IS NULL OR v_slot_local_date <= sh.effective_to)
    ) INTO v_shift_ok;

    IF NOT v_shift_ok THEN
      RETURN jsonb_build_object('ok', false, 'code', 'OUTSIDE_SHIFT', 'message', 'Slot outside shift');
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_daily_jobs
    FROM public.appointments a
    WHERE a.demo_session_id = p_demo_session_id
      AND a.technician_id = v_item.to_technician_id
      AND a.status IN ('scheduled', 'confirmed', 'in_progress')
      AND a.id <> v_item.appointment_id
      AND a.id NOT IN (SELECT appointment_id FROM pg_temp.recovery_apply_rows WHERE apply_change)
      AND (a.scheduled_start AT TIME ZONE v_tz)::DATE = v_slot_local_date;

    IF v_daily_jobs >= v_tech.max_daily_jobs THEN
      RETURN jsonb_build_object('ok', false, 'code', 'WORKLOAD_EXCEEDED', 'message', 'Technician at max daily jobs');
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.demo_session_id = p_demo_session_id
        AND a.technician_id = v_item.to_technician_id
        AND a.id <> v_item.appointment_id
        AND a.id NOT IN (SELECT appointment_id FROM pg_temp.recovery_apply_rows WHERE apply_change)
        AND a.status IN ('scheduled', 'confirmed', 'in_progress')
        AND tstzrange(a.scheduled_start, a.scheduled_end, '[)') && tstzrange(v_item.new_start, v_item.new_end, '[)')
    ) INTO v_db_conflict;

    IF v_db_conflict THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SCHEDULE_CONFLICT', 'message', 'Overlapping appointment exists');
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_temp.recovery_apply_rows a
    JOIN pg_temp.recovery_apply_rows b
      ON a.to_technician_id = b.to_technician_id
     AND a.appointment_id < b.appointment_id
     AND a.apply_change AND b.apply_change
     AND tstzrange(a.new_start, a.new_end, '[)') && tstzrange(b.new_start, b.new_end, '[)')
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_OVERLAP', 'message', 'Plan-level assignment overlap');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (
      SELECT
        r.to_technician_id AS tech_id,
        (r.new_start AT TIME ZONE v_tz)::DATE AS local_date,
        COUNT(*)::INTEGER AS proposed_count
      FROM pg_temp.recovery_apply_rows r
      WHERE r.apply_change
      GROUP BY r.to_technician_id, (r.new_start AT TIME ZONE v_tz)::DATE
    ) pc
    JOIN public.technicians t ON t.id = pc.tech_id AND t.demo_session_id = p_demo_session_id
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::INTEGER AS existing_count
      FROM public.appointments a
      WHERE a.demo_session_id = p_demo_session_id
        AND a.technician_id = pc.tech_id
        AND a.status IN ('scheduled', 'confirmed', 'in_progress')
        AND a.id NOT IN (SELECT appointment_id FROM pg_temp.recovery_apply_rows WHERE apply_change)
        AND (a.scheduled_start AT TIME ZONE v_tz)::DATE = pc.local_date
    ) ec ON TRUE
    WHERE COALESCE(ec.existing_count, 0) + pc.proposed_count > t.max_daily_jobs
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKLOAD_EXCEEDED', 'message', 'Plan would exceed daily workload');
  END IF;

  IF v_disruption.status NOT IN ('active', 'resolved') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DISRUPTION_SCOPE', 'message', 'Disruption no longer eligible for apply');
  END IF;

  -- Phase 2: mutations inside implicit subtransaction (BEGIN … EXCEPTION … END).
  -- PRE-DEPLOY (production): remove plan_json.__integrationMutFailAfterFirst failure injection below.
  BEGIN
    FOR v_item IN
      SELECT * FROM pg_temp.recovery_apply_rows ORDER BY appointment_id
    LOOP
      IF NOT v_item.apply_change THEN
        CONTINUE;
      END IF;

      SELECT * INTO v_appt
      FROM public.appointments
      WHERE id = v_item.appointment_id
        AND demo_session_id = p_demo_session_id
      FOR UPDATE;

      v_bline := v_baseline -> v_item.appointment_id::TEXT;
      IF v_appt.technician_id IS DISTINCT FROM (v_bline ->> 'technicianId')::UUID
         OR v_appt.scheduled_start IS DISTINCT FROM (v_bline ->> 'start')::TIMESTAMPTZ
         OR v_appt.scheduled_end IS DISTINCT FROM (v_bline ->> 'end')::TIMESTAMPTZ
         OR v_appt.status::TEXT IS DISTINCT FROM v_bline ->> 'status'
      THEN
        RAISE EXCEPTION 'STALE_APPOINTMENT_DURING_MUTATION' USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.appointments
      SET technician_id = v_item.to_technician_id,
          scheduled_start = v_item.new_start,
          scheduled_end = v_item.new_end,
          status = CASE WHEN v_item.new_start = (v_bline ->> 'start')::TIMESTAMPTZ THEN 'confirmed' ELSE 'scheduled' END,
          updated_at = v_now
      WHERE id = v_item.appointment_id
        AND demo_session_id = p_demo_session_id;

      v_applied := v_applied + 1;

      SELECT * INTO v_customer FROM public.customers
      WHERE id = v_appt.customer_id AND demo_session_id = p_demo_session_id;

      SELECT * INTO v_tech FROM public.technicians
      WHERE id = v_item.to_technician_id AND demo_session_id = p_demo_session_id;

      v_execution_key := v_item.execution_key;

      INSERT INTO public.notifications (
        demo_session_id,
        customer_id,
        channel,
        recipient,
        subject,
        body,
        status,
        related_entity_type,
        related_entity_id,
        metadata_json
      )
      SELECT
        p_demo_session_id,
        v_appt.customer_id,
        'email',
        v_customer.email,
        '[SIMULATED] Schedule change — ServiceOps demo',
        format(
          '[SIMULATED — demo outbox] Your appointment was updated due to a technician availability change. New technician: %s. Time: %s (%s). Ref: %s. No email was sent.',
          v_tech.full_name,
          to_char(v_item.new_start AT TIME ZONE v_tz, 'YYYY-MM-DD FMHH12:MI AM'),
          v_tz,
          v_item.appointment_id
        ),
        'simulated_queued',
        'recovery_reschedule',
        v_item.appointment_id,
        jsonb_build_object(
          'recoveryExecutionKey', v_execution_key,
          'recoveryPlanId', p_recovery_plan_id,
          'workflowRunId', p_workflow_run_id,
          'planVersion', p_plan_version,
          'requestIdempotencyKey', p_idempotency_key
        )
      WHERE NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.demo_session_id = p_demo_session_id
          AND n.metadata_json ->> 'recoveryExecutionKey' = v_execution_key
      );

      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      IF v_row_count > 0 THEN
        v_notifications := v_notifications + 1;
      END IF;

      -- Integration-only synthetic rollback probe (must not ship to production).
      IF v_applied >= 1 AND COALESCE((v_plan.plan_json ->> '__integrationMutFailAfterFirst')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'mutation_phase_probe';
      END IF;
    END LOOP;

    UPDATE public.recovery_plans
    SET status = CASE WHEN v_unresolved_count > 0 THEN 'partial' ELSE 'applied' END,
        updated_at = v_now
    WHERE id = p_recovery_plan_id;

    v_state := v_state || jsonb_build_object(
      'execution', jsonb_build_object(
        'applied', true,
        'appliedCount', v_applied,
        'unresolvedCount', v_unresolved_count,
        'notificationCount', v_notifications,
        'requestIdempotencyKey', p_idempotency_key,
        'recoveryExecutionRunKey', v_execution_run_key,
        'recoveryPlanId', p_recovery_plan_id,
        'approvedPlanVersion', p_plan_version,
        'appliedAt', v_now
      )
    );

    UPDATE public.workflow_runs
    SET status = 'completed',
        state_json = v_state,
        completed_at = v_now,
        updated_at = v_now
    WHERE id = p_workflow_run_id;

  EXCEPTION
    WHEN exclusion_violation THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SCHEDULE_CONFLICT', 'message', 'Schedule overlap rejected during recovery apply');
    WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'Duplicate recovery execution notification');
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', CASE WHEN SQLSTATE = 'P0001' THEN 'STALE_APPOINTMENT' ELSE 'TRANSACTION_FAILED' END,
        'message', 'Recovery mutation failed',
        'sqlState', SQLSTATE
      );
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'RECOVERY_APPLIED',
    'applied', v_applied,
    'unresolved', v_unresolved_count,
    'notifications', v_notifications,
    'workflowStatus', 'completed'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) TO service_role;