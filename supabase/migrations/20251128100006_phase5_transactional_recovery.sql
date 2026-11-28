-- Phase 5 — transactional recovery execution (manual apply only)

ALTER TABLE recovery_plans
  ADD COLUMN IF NOT EXISTS strategy_id TEXT,
  ADD COLUMN IF NOT EXISTS workflow_run_id UUID REFERENCES workflow_runs (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS plan_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS validation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS supervisor_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_recovery_plans_disruption ON recovery_plans (disruption_id, strategy_id);

-- Prevent duplicate active disruptions for same technician/session (overlapping windows)
CREATE UNIQUE INDEX IF NOT EXISTS idx_disruptions_active_technician_session
  ON disruptions (demo_session_id, technician_id)
  WHERE status = 'active';

-- Recovery reschedule notifications — separate from booking confirmation index
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_recovery_entity_unique
  ON notifications (demo_session_id, related_entity_type, related_entity_id)
  WHERE related_entity_type = 'appointment_recovery' AND status IN ('simulated_queued', 'simulated_sent');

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
  v_state JSONB;
  v_assignments JSONB;
  v_item JSONB;
  v_appt_id UUID;
  v_from_tech UUID;
  v_to_tech UUID;
  v_new_start TIMESTAMPTZ;
  v_new_end TIMESTAMPTZ;
  v_item_unresolved BOOLEAN;
  v_unresolved_count INTEGER := 0;
  v_appt public.appointments%ROWTYPE;
  v_tech public.technicians%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_service public.services%ROWTYPE;
  v_tz TEXT := 'America/Chicago';
  v_applied INTEGER := 0;
  v_notifications INTEGER := 0;
  v_skill_ok BOOLEAN;
  v_shift_ok BOOLEAN;
  v_conflict BOOLEAN;
  v_disruption_active BOOLEAN;
  v_daily_jobs INTEGER;
  v_dow SMALLINT;
  v_slot_local_date DATE;
  v_start_local TIME;
  v_end_local TIME;
  v_notif_key TEXT;
  v_existing_notif UUID;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'idempotency_key required (min 8 chars)');
  END IF;

  SELECT * INTO v_run
  FROM public.workflow_runs
  WHERE id = p_workflow_run_id
    AND demo_session_id = p_demo_session_id
    AND workflow_type = 'recovery'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Recovery workflow run not found');
  END IF;

  v_state := v_run.state_json;

  IF v_run.status = 'completed' AND (v_state #>> '{execution,applied}')::BOOLEAN IS TRUE THEN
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

  IF NOT FOUND OR v_approval.status <> 'approved' OR v_approval.subject_type <> 'recovery_plan' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'APPROVAL_REQUIRED', 'message', 'Approved recovery_plan approval required');
  END IF;

  SELECT * INTO v_plan
  FROM public.recovery_plans
  WHERE id = p_recovery_plan_id
    AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Recovery plan not found');
  END IF;

  IF v_approval.subject_id <> v_plan.id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'APPROVAL_MISMATCH', 'message', 'Approval does not match recovery plan');
  END IF;

  IF v_plan.plan_version IS DISTINCT FROM p_plan_version THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_PLAN', 'message', 'Recovery plan version no longer current');
  END IF;

  IF v_plan.status IN ('applied', 'partial') THEN
    RETURN jsonb_build_object('ok', true, 'code', 'ALREADY_APPLIED', 'workflowStatus', v_run.status);
  END IF;

  v_assignments := v_plan.plan_json -> 'assignments';
  IF v_assignments IS NULL OR jsonb_typeof(v_assignments) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Plan has no assignments array');
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_assignments)
  LOOP
    v_appt_id := NULLIF(v_item ->> 'appointmentId', '')::UUID;
    v_from_tech := NULLIF(v_item ->> 'fromTechnicianId', '')::UUID;
    v_to_tech := NULLIF(v_item ->> 'toTechnicianId', '')::UUID;
    v_new_start := NULLIF(v_item ->> 'newStart', '')::TIMESTAMPTZ;
    v_new_end := NULLIF(v_item ->> 'newEnd', '')::TIMESTAMPTZ;
    IF v_appt_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PLAN', 'message', 'Assignment missing appointmentId');
    END IF;

  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_assignments)
  LOOP
    v_appt_id := NULLIF(v_item ->> 'appointmentId', '')::UUID;
    v_from_tech := NULLIF(v_item ->> 'fromTechnicianId', '')::UUID;
    v_to_tech := NULLIF(v_item ->> 'toTechnicianId', '')::UUID;
    v_new_start := NULLIF(v_item ->> 'newStart', '')::TIMESTAMPTZ;
    v_new_end := NULLIF(v_item ->> 'newEnd', '')::TIMESTAMPTZ;
    v_item_unresolved := COALESCE((v_item ->> 'unresolved')::BOOLEAN, FALSE);

    SELECT * INTO v_appt
    FROM public.appointments
    WHERE id = v_appt_id AND demo_session_id = p_demo_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'APPOINTMENT_SCOPE', 'message', 'Appointment not in session');
    END IF;

    IF v_appt.status IN ('completed', 'cancelled') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'APPOINTMENT_STATE', 'message', 'Appointment no longer eligible');
    END IF;

    IF NOT v_item_unresolved AND v_appt.technician_id IS DISTINCT FROM v_from_tech THEN
      RETURN jsonb_build_object('ok', false, 'code', 'STALE_APPOINTMENT', 'message', 'Appointment assignment changed since planning');
    END IF;

    IF v_item_unresolved OR v_to_tech IS NULL THEN
      v_unresolved_count := v_unresolved_count + 1;
      CONTINUE;
    END IF;

    IF v_new_start IS NULL OR v_new_end IS NULL OR v_new_end <= v_new_start THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SLOT', 'message', 'Invalid reassignment slot');
    END IF;

    SELECT * INTO v_tech
    FROM public.technicians
    WHERE id = v_to_tech AND demo_session_id = p_demo_session_id
    FOR UPDATE;

    IF NOT FOUND OR v_tech.status <> 'active' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TECH_INACTIVE', 'message', 'Replacement technician not active');
    END IF;

    SELECT * INTO v_service FROM public.services
    WHERE id = v_appt.service_id AND demo_session_id = p_demo_session_id;

    IF cardinality(v_service.required_skills) > 0 THEN
      SELECT NOT EXISTS (
        SELECT 1 FROM unnest(v_service.required_skills) req(skill)
        WHERE NOT EXISTS (
          SELECT 1 FROM public.technician_skills ts
          WHERE ts.technician_id = v_to_tech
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
        AND d.technician_id = v_to_tech
        AND d.status = 'active'
        AND tstzrange(d.unavailable_from, COALESCE(d.unavailable_until, v_new_end + interval '1 day'), '[)')
          && tstzrange(v_new_start, v_new_end, '[)')
    ) INTO v_disruption_active;

    IF v_disruption_active THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TECH_UNAVAILABLE', 'message', 'Replacement technician disrupted');
    END IF;

    v_dow := EXTRACT(DOW FROM (v_new_start AT TIME ZONE v_tz))::SMALLINT;
    v_slot_local_date := (v_new_start AT TIME ZONE v_tz)::DATE;
    v_start_local := (v_new_start AT TIME ZONE v_tz)::TIME;
    v_end_local := (v_new_end AT TIME ZONE v_tz)::TIME;

    SELECT EXISTS (
      SELECT 1 FROM public.technician_shifts sh
      WHERE sh.technician_id = v_to_tech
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
      AND a.technician_id = v_to_tech
      AND a.status IN ('scheduled', 'confirmed', 'in_progress', 'rescheduled')
      AND a.id <> v_appt_id
      AND (a.scheduled_start AT TIME ZONE v_tz)::DATE = v_slot_local_date;

    IF v_daily_jobs >= v_tech.max_daily_jobs THEN
      RETURN jsonb_build_object('ok', false, 'code', 'WORKLOAD_EXCEEDED', 'message', 'Technician at max daily jobs');
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.demo_session_id = p_demo_session_id
        AND a.technician_id = v_to_tech
        AND a.id <> v_appt_id
        AND a.status IN ('scheduled', 'confirmed', 'in_progress', 'rescheduled')
        AND tstzrange(a.scheduled_start, a.scheduled_end, '[)') && tstzrange(v_new_start, v_new_end, '[)')
    ) INTO v_conflict;

    IF v_conflict THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SCHEDULE_CONFLICT', 'message', 'Overlapping appointment');
    END IF;

    UPDATE public.appointments
    SET technician_id = v_to_tech,
        scheduled_start = v_new_start,
        scheduled_end = v_new_end,
        status = CASE
          WHEN v_new_start = v_appt.scheduled_start THEN 'confirmed'
          ELSE 'scheduled'
        END,
        updated_at = (NOW() AT TIME ZONE 'UTC')
    WHERE id = v_appt_id
      AND demo_session_id = p_demo_session_id;

    v_applied := v_applied + 1;

    SELECT * INTO v_customer FROM public.customers
    WHERE id = v_appt.customer_id AND demo_session_id = p_demo_session_id;

    v_notif_key := 'recovery-' || p_recovery_plan_id::TEXT || '-' || v_appt_id::TEXT || '-' || trim(p_idempotency_key);

    SELECT id INTO v_existing_notif
    FROM public.notifications
    WHERE demo_session_id = p_demo_session_id
      AND related_entity_type = 'appointment_recovery'
      AND related_entity_id = v_appt_id;

    IF v_existing_notif IS NULL THEN
      INSERT INTO public.notifications (
        demo_session_id,
        customer_id,
        channel,
        recipient,
        subject,
        body,
        status,
        related_entity_type,
        related_entity_id
      ) VALUES (
        p_demo_session_id,
        v_appt.customer_id,
        'email',
        v_customer.email,
        '[SIMULATED] Schedule change — ServiceOps demo',
        format(
          '[SIMULATED — demo outbox] Your appointment was updated due to a technician availability change. New technician: %s. Time: %s (%s). Ref: %s. No email was sent.',
          v_tech.full_name,
          to_char(v_new_start AT TIME ZONE v_tz, 'YYYY-MM-DD FMHH12:MI AM'),
          v_tz,
          v_appt_id
        ),
        'simulated_queued',
        'appointment_recovery',
        v_appt_id
      );
      v_notifications := v_notifications + 1;
    END IF;
  END LOOP;

  UPDATE public.recovery_plans
  SET status = CASE WHEN v_unresolved_count > 0 THEN 'partial' ELSE 'applied' END,
      updated_at = (NOW() AT TIME ZONE 'UTC')
  WHERE id = p_recovery_plan_id;

  v_state := v_state || jsonb_build_object(
    'execution', jsonb_build_object(
      'applied', true,
      'appliedCount', v_applied,
      'unresolvedCount', v_unresolved_count,
      'notificationCount', v_notifications,
      'idempotencyKey', p_idempotency_key,
      'appliedAt', (NOW() AT TIME ZONE 'UTC')
    )
  );

  UPDATE public.workflow_runs
  SET status = 'completed',
      state_json = v_state,
      completed_at = (NOW() AT TIME ZONE 'UTC'),
      updated_at = (NOW() AT TIME ZONE 'UTC')
  WHERE id = p_workflow_run_id;

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'RECOVERY_APPLIED',
    'applied', v_applied,
    'unresolved', v_unresolved_count,
    'notifications', v_notifications,
    'workflowStatus', 'completed'
  );

EXCEPTION
  WHEN exclusion_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SCHEDULE_CONFLICT', 'message', 'GiST overlap rejected reassignment');
  WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'Duplicate recovery execution');
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'TRANSACTION_FAILED',
      'message', 'Recovery transaction failed',
      'sqlState', SQLSTATE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.apply_recovery_plan_transactional(UUID, UUID, UUID, UUID, TEXT, INTEGER) TO service_role;