-- Phase 4 — transactional booking confirmation RPC (synthetic demo only)
-- Apply manually after review; do not auto-apply to production without approval.

-- Prevent duplicate booking confirmation notifications per appointment
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_booking_entity_unique
  ON notifications (demo_session_id, related_entity_type, related_entity_id)
  WHERE related_entity_type = 'appointment' AND status IN ('simulated_queued', 'simulated_sent');

CREATE OR REPLACE FUNCTION public.confirm_workflow_booking(
  p_demo_session_id UUID,
  p_workflow_run_id UUID,
  p_idempotency_key TEXT,
  p_customer_confirmed BOOLEAN,
  p_decline BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.workflow_runs%ROWTYPE;
  v_state JSONB;
  v_proposal JSONB;
  v_supervisor JSONB;
  v_customer_id UUID;
  v_service_id UUID;
  v_technician_id UUID;
  v_slot_start TIMESTAMPTZ;
  v_slot_end TIMESTAMPTZ;
  v_quoted_cents INTEGER;
  v_address JSONB;
  v_service public.services%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_technician public.technicians%ROWTYPE;
  v_existing_appt public.appointments%ROWTYPE;
  v_service_request_id UUID;
  v_appointment_id UUID;
  v_approval_id UUID;
  v_notification_id UUID;
  v_expected_price INTEGER;
  v_urgency TEXT;
  v_appt_key TEXT;
  v_tz TEXT := 'America/Chicago';
  v_dow SMALLINT;
  v_start_local TIME;
  v_end_local TIME;
  v_shift_ok BOOLEAN;
  v_skill_ok BOOLEAN;
  v_conflict BOOLEAN;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'idempotency_key required (min 8 chars)');
  END IF;

  SELECT * INTO v_run
  FROM public.workflow_runs
  WHERE id = p_workflow_run_id
    AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Workflow run not found for session');
  END IF;

  v_state := v_run.state_json;
  v_proposal := v_state -> 'proposal';
  v_supervisor := v_state -> 'supervisor';

  -- Idempotent replay: already completed with appointment on record
  IF v_run.status = 'completed' THEN
  v_appointment_id := NULLIF(v_state #>> '{booking,appointmentId}', '')::UUID;
    IF v_appointment_id IS NOT NULL THEN
      SELECT * INTO v_existing_appt FROM public.appointments WHERE id = v_appointment_id;
      IF FOUND THEN
        RETURN jsonb_build_object(
          'ok', true,
          'code', 'ALREADY_BOOKED',
          'appointmentId', v_existing_appt.id,
          'serviceRequestId', v_existing_appt.service_request_id,
          'workflowStatus', 'completed'
        );
      END IF;
    END IF;
  END IF;

  IF p_decline IS TRUE OR p_customer_confirmed IS NOT TRUE THEN
    IF p_decline IS NOT TRUE AND p_customer_confirmed IS NOT TRUE THEN
      RETURN jsonb_build_object('ok', false, 'code', 'CONFIRMATION_REQUIRED', 'message', 'Explicit customer confirmation required');
    END IF;
    IF v_run.status NOT IN ('awaiting_confirmation', 'running') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Workflow cannot be declined in current status');
    END IF;
    UPDATE public.workflow_runs
    SET status = 'cancelled',
        state_json = v_state || jsonb_build_object('status', 'cancelled', 'declinedAt', (NOW() AT TIME ZONE 'UTC')),
        completed_at = (NOW() AT TIME ZONE 'UTC'),
        updated_at = (NOW() AT TIME ZONE 'UTC')
    WHERE id = p_workflow_run_id;
    RETURN jsonb_build_object('ok', true, 'code', 'DECLINED', 'workflowStatus', 'cancelled');
  END IF;

  IF v_run.status <> 'awaiting_confirmation' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Workflow is not awaiting confirmation');
  END IF;

  IF v_run.status = 'escalated' OR (v_supervisor ->> 'decision') IS DISTINCT FROM 'accept' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNSAFE_WORKFLOW', 'message', 'Supervisor must accept before booking');
  END IF;

  IF v_proposal IS NULL OR jsonb_typeof(v_proposal) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_PROPOSAL', 'message', 'No persisted proposal on workflow');
  END IF;

  IF COALESCE((v_proposal ->> 'booked')::BOOLEAN, FALSE) IS TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_BOOKED', 'message', 'Proposal already marked booked');
  END IF;

  v_customer_id := NULLIF(v_proposal ->> 'customerId', '')::UUID;
  v_service_id := NULLIF(v_proposal ->> 'serviceId', '')::UUID;
  v_technician_id := NULLIF(v_proposal ->> 'technicianId', '')::UUID;
  v_slot_start := NULLIF(v_proposal ->> 'slotStart', '')::TIMESTAMPTZ;
  v_slot_end := NULLIF(v_proposal ->> 'slotEnd', '')::TIMESTAMPTZ;
  v_quoted_cents := NULLIF(v_proposal ->> 'quotedPriceCents', '')::INTEGER;
  v_address := v_proposal -> 'address';

  IF v_customer_id IS NULL OR v_service_id IS NULL OR v_technician_id IS NULL
     OR v_slot_start IS NULL OR v_slot_end IS NULL OR v_quoted_cents IS NULL OR v_address IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STALE_PROPOSAL', 'message', 'Incomplete proposal fields');
  END IF;

  IF v_slot_end <= v_slot_start THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SLOT', 'message', 'Invalid appointment window');
  END IF;

  IF v_slot_start < (NOW() AT TIME ZONE 'UTC') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PAST_APPOINTMENT', 'message', 'Appointment is in the past');
  END IF;

  SELECT * INTO v_customer FROM public.customers
  WHERE id = v_customer_id AND demo_session_id = p_demo_session_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_SCOPE', 'message', 'Customer not in session');
  END IF;

  SELECT * INTO v_service FROM public.services
  WHERE id = v_service_id AND demo_session_id = p_demo_session_id AND active IS TRUE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SERVICE_INACTIVE', 'message', 'Service missing or inactive');
  END IF;

  IF v_service.requires_estimate IS TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ESTIMATE_REQUIRED', 'message', 'Service requires estimate before booking');
  END IF;

  v_urgency := COALESCE(v_state #>> '{triage,urgency}', 'normal');
  v_expected_price := v_service.base_price_cents;
  IF v_urgency = 'high' THEN
    v_expected_price := v_expected_price + 1500;
  ELSIF v_urgency = 'emergency' THEN
    v_expected_price := v_expected_price + 3500;
  END IF;

  IF v_quoted_cents IS DISTINCT FROM v_expected_price THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'PRICE_MISMATCH',
      'message', 'Quoted price no longer matches catalogue',
      'expectedPriceCents', v_expected_price,
      'quotedPriceCents', v_quoted_cents
    );
  END IF;

  IF (v_proposal ->> 'serviceCode') IS NOT NULL AND (v_proposal ->> 'serviceCode') <> v_service.code THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PROPOSAL_TAMPERED', 'message', 'Service code does not match catalogue');
  END IF;

  SELECT * INTO v_technician FROM public.technicians
  WHERE id = v_technician_id AND demo_session_id = p_demo_session_id;
  IF NOT FOUND OR v_technician.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TECH_INACTIVE', 'message', 'Technician not active in session');
  END IF;

  IF cardinality(v_service.required_skills) > 0 THEN
    SELECT NOT EXISTS (
      SELECT 1
      FROM unnest(v_service.required_skills) req(skill)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.technician_skills ts
        WHERE ts.technician_id = v_technician_id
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

  v_dow := EXTRACT(DOW FROM (v_slot_start AT TIME ZONE v_tz))::SMALLINT;
  v_start_local := (v_slot_start AT TIME ZONE v_tz)::TIME;
  v_end_local := (v_slot_end AT TIME ZONE v_tz)::TIME;

  SELECT EXISTS (
    SELECT 1 FROM public.technician_shifts sh
    WHERE sh.technician_id = v_technician_id
      AND sh.demo_session_id = p_demo_session_id
      AND sh.day_of_week = v_dow
      AND v_start_local >= sh.shift_start_local
      AND v_end_local <= sh.shift_end_local
  ) INTO v_shift_ok;

  IF NOT v_shift_ok THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OUTSIDE_SHIFT', 'message', 'Slot outside technician shift');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.demo_session_id = p_demo_session_id
      AND a.technician_id = v_technician_id
      AND a.status IN ('scheduled', 'confirmed', 'in_progress')
      AND tstzrange(a.scheduled_start, a.scheduled_end, '[)') && tstzrange(v_slot_start, v_slot_end, '[)')
  ) INTO v_conflict;

  IF v_conflict THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SCHEDULE_CONFLICT', 'message', 'Overlapping appointment exists');
  END IF;

  v_appt_key := 'workflow-' || p_workflow_run_id::TEXT || '-' || trim(p_idempotency_key);

  SELECT * INTO v_existing_appt FROM public.appointments
  WHERE demo_session_id = p_demo_session_id AND idempotency_key = v_appt_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_BOOKED',
      'appointmentId', v_existing_appt.id,
      'serviceRequestId', v_existing_appt.service_request_id,
      'workflowStatus', 'completed'
    );
  END IF;

  -- lock technician row to serialize concurrent bookings
  PERFORM 1 FROM public.technicians WHERE id = v_technician_id FOR UPDATE;

  INSERT INTO public.service_requests (
    demo_session_id,
    customer_id,
    service_id,
    status,
    urgency,
    description,
    service_address_json,
    customer_confirmed_at
  ) VALUES (
    p_demo_session_id,
    v_customer_id,
    v_service_id,
    'booked',
    v_urgency,
    COALESCE(v_state ->> 'customerRequest', 'Booking confirmed via Service Desk'),
    v_address,
    (NOW() AT TIME ZONE 'UTC')
  )
  RETURNING id INTO v_service_request_id;

  INSERT INTO public.appointments (
    demo_session_id,
    service_request_id,
    customer_id,
    technician_id,
    service_id,
    status,
    scheduled_start,
    scheduled_end,
    quoted_price_cents,
    address_json,
    idempotency_key
  ) VALUES (
    p_demo_session_id,
    v_service_request_id,
    v_customer_id,
    v_technician_id,
    v_service_id,
    'confirmed',
    v_slot_start,
    v_slot_end,
    v_quoted_cents,
    v_address,
    v_appt_key
  )
  RETURNING id INTO v_appointment_id;

  INSERT INTO public.approvals (
    demo_session_id,
    subject_type,
    subject_id,
    status,
    requested_by,
    decided_at,
    decision_notes
  ) VALUES (
    p_demo_session_id,
    'booking',
    v_appointment_id,
    'approved',
    'customer_confirmation',
    (NOW() AT TIME ZONE 'UTC'),
    'Explicit customer confirmation via Service Desk (synthetic demo)'
  )
  RETURNING id INTO v_approval_id;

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
    v_customer_id,
    'email',
    v_customer.email,
  '[SIMULATED] Booking confirmation — ServiceOps demo',
    format(
      '[SIMULATED — demo outbox] Your %s appointment is confirmed. Ref: %s. Time: %s (%s). Technician: %s. Approved price: $%s USD. No email was sent.',
      v_service.name,
      v_appointment_id,
      to_char(v_slot_start AT TIME ZONE v_tz, 'YYYY-MM-DD FMHH12:MI AM'),
      v_tz,
      v_technician.full_name,
      trim(to_char(v_quoted_cents / 100.0, '999990.00'))
    ),
    'simulated_queued',
    'appointment',
    v_appointment_id
  )
  RETURNING id INTO v_notification_id;

  v_state := v_state
    || jsonb_build_object(
      'status', 'completed',
      'stage', 'finalizing',
      'proposal', v_proposal || jsonb_build_object('booked', true, 'awaitingCustomerConfirmation', false, 'appointmentId', v_appointment_id),
      'booking', jsonb_build_object(
        'appointmentId', v_appointment_id,
        'serviceRequestId', v_service_request_id,
        'approvalId', v_approval_id,
        'notificationId', v_notification_id,
        'confirmedAt', (NOW() AT TIME ZONE 'UTC')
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
    'code', 'BOOKED',
    'appointmentId', v_appointment_id,
    'serviceRequestId', v_service_request_id,
    'approvalId', v_approval_id,
    'notificationId', v_notification_id,
    'workflowStatus', 'completed'
  );

EXCEPTION
  WHEN exclusion_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SCHEDULE_CONFLICT', 'message', 'Database rejected overlapping appointment');
  WHEN unique_violation THEN
    SELECT * INTO v_existing_appt FROM public.appointments
    WHERE demo_session_id = p_demo_session_id AND idempotency_key = v_appt_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'ok', true,
        'code', 'ALREADY_BOOKED',
        'appointmentId', v_existing_appt.id,
        'serviceRequestId', v_existing_appt.service_request_id,
        'workflowStatus', 'completed'
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT', 'message', 'Concurrent booking conflict');
  WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TRANSACTION_FAILED', 'message', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) FROM anon;
REVOKE ALL ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) TO service_role;