-- Phase 7.2 — session schedule transaction locks (booking RPC + row triggers)

CREATE OR REPLACE FUNCTION public.trg_acquire_session_schedule_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('serviceops_schedule:' || NEW.demo_session_id::TEXT));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_schedule_lock ON public.appointments;
CREATE TRIGGER trg_appointments_schedule_lock
  BEFORE INSERT OR UPDATE OF scheduled_start, scheduled_end, technician_id, status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.trg_acquire_session_schedule_lock();

DROP TRIGGER IF EXISTS trg_disruptions_schedule_lock ON public.disruptions;
CREATE TRIGGER trg_disruptions_schedule_lock
  BEFORE INSERT OR UPDATE OF unavailable_from, unavailable_until, technician_id, status ON public.disruptions
  FOR EACH ROW EXECUTE FUNCTION public.trg_acquire_session_schedule_lock();

-- Phase 4 — hardening pass for confirm_workflow_booking (apply after 20251127100004)
-- Manual apply only.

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
SET search_path = public, pg_temp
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
  v_business public.businesses%ROWTYPE;
  v_pricing_rules JSONB;
  v_existing_appt public.appointments%ROWTYPE;
  v_service_request_id UUID;
  v_appointment_id UUID;
  v_approval_id UUID;
  v_notification_id UUID;
  v_expected_price INTEGER;
  v_high_surcharge INTEGER := 1500;
  v_emergency_surcharge INTEGER := 3500;
  v_urgency TEXT;
  v_appt_key TEXT;
  v_tz TEXT := 'America/Chicago';
  v_dow SMALLINT;
  v_slot_local_date DATE;
  v_start_local TIME;
  v_end_local TIME;
  v_shift_ok BOOLEAN;
  v_skill_ok BOOLEAN;
  v_conflict BOOLEAN;
  v_daily_jobs INTEGER;
  v_duration_minutes INTEGER;
  v_disruption_active BOOLEAN;
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'idempotency_key required (min 8 chars)');
  END IF;

  IF p_decline IS NOT TRUE AND p_customer_confirmed IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CONFIRMATION_REQUIRED', 'message', 'Explicit customer confirmation required');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('serviceops_schedule:' || p_demo_session_id::TEXT));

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

  IF v_run.status = 'completed' THEN
    v_appointment_id := NULLIF(v_state #>> '{booking,appointmentId}', '')::UUID;
    IF v_appointment_id IS NOT NULL THEN
      SELECT * INTO v_existing_appt
      FROM public.appointments
      WHERE id = v_appointment_id
        AND demo_session_id = p_demo_session_id;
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

  IF p_decline IS TRUE THEN
    IF v_run.status NOT IN ('awaiting_confirmation', 'running') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Workflow cannot be declined in current status');
    END IF;
    UPDATE public.workflow_runs
    SET status = 'cancelled',
        state_json = v_state || jsonb_build_object('status', 'cancelled', 'declinedAt', NOW()),
        completed_at = NOW(),
        updated_at = NOW()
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

  -- Lock technician before availability re-checks to close TOCTOU gap.
  SELECT * INTO v_technician
  FROM public.technicians
  WHERE id = v_technician_id AND demo_session_id = p_demo_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_technician.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TECH_INACTIVE', 'message', 'Technician not active in session');
  END IF;

  IF v_slot_end <= v_slot_start THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SLOT', 'message', 'Invalid appointment window');
  END IF;

  IF v_slot_start < NOW() THEN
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

  v_duration_minutes := v_service.duration_minutes;
  IF EXTRACT(EPOCH FROM (v_slot_end - v_slot_start))::INTEGER <> v_duration_minutes * 60 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SLOT', 'message', 'Slot duration does not match service catalogue');
  END IF;

  SELECT * INTO v_business FROM public.businesses WHERE demo_session_id = p_demo_session_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_BUSINESS', 'message', 'Business not configured for session');
  END IF;

  SELECT policy_json INTO v_pricing_rules
  FROM public.business_policies
  WHERE demo_session_id = p_demo_session_id
    AND policy_key = 'pricing_rules'
    AND active IS TRUE
  LIMIT 1;

  IF v_pricing_rules IS NOT NULL THEN
    v_high_surcharge := COALESCE((v_pricing_rules ->> 'highUrgencyCents')::INTEGER, v_high_surcharge);
    v_emergency_surcharge := COALESCE((v_pricing_rules ->> 'emergencyUrgencyCents')::INTEGER, v_emergency_surcharge);
  END IF;

  IF v_service.requires_estimate IS TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ESTIMATE_REQUIRED', 'message', 'Service requires estimate before booking');
  END IF;

  v_urgency := COALESCE(v_state #>> '{triage,urgency}', 'normal');
  v_expected_price := v_service.base_price_cents;
  IF v_urgency = 'high' THEN
    v_expected_price := v_expected_price + v_high_surcharge;
  ELSIF v_urgency = 'emergency' THEN
    v_expected_price := v_expected_price + v_emergency_surcharge;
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

  SELECT EXISTS (
    SELECT 1 FROM public.disruptions d
    WHERE d.demo_session_id = p_demo_session_id
      AND d.technician_id = v_technician_id
      AND d.status = 'active'
      AND tstzrange(d.unavailable_from, COALESCE(d.unavailable_until, v_slot_end + interval '1 day'), '[)')
        && tstzrange(v_slot_start, v_slot_end, '[)')
  ) INTO v_disruption_active;

  IF v_disruption_active THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TECH_UNAVAILABLE', 'message', 'Technician has active disruption');
  END IF;

  IF cardinality(v_service.required_skills) > 0 THEN
    SELECT NOT EXISTS (
      SELECT 1 FROM unnest(v_service.required_skills) req(skill)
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
  v_slot_local_date := (v_slot_start AT TIME ZONE v_tz)::DATE;
  v_start_local := (v_slot_start AT TIME ZONE v_tz)::TIME;
  v_end_local := (v_slot_end AT TIME ZONE v_tz)::TIME;

  SELECT EXISTS (
    SELECT 1 FROM public.technician_shifts sh
    WHERE sh.technician_id = v_technician_id
      AND sh.demo_session_id = p_demo_session_id
      AND sh.day_of_week = v_dow
      AND v_start_local >= sh.shift_start_local
      AND v_end_local <= sh.shift_end_local
      AND (sh.effective_from IS NULL OR v_slot_local_date >= sh.effective_from)
      AND (sh.effective_to IS NULL OR v_slot_local_date <= sh.effective_to)
  ) INTO v_shift_ok;

  IF NOT v_shift_ok THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OUTSIDE_SHIFT', 'message', 'Slot outside technician shift');
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_daily_jobs
  FROM public.appointments a
  WHERE a.demo_session_id = p_demo_session_id
    AND a.technician_id = v_technician_id
    AND a.status IN ('scheduled', 'confirmed', 'in_progress')
    AND (a.scheduled_start AT TIME ZONE v_tz)::DATE = v_slot_local_date;

  IF v_daily_jobs >= v_technician.max_daily_jobs THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKLOAD_EXCEEDED', 'message', 'Technician at max daily jobs');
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
    NOW()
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
    NOW(),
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
        'confirmedAt', NOW()
      )
    );

  UPDATE public.workflow_runs
  SET status = 'completed',
      state_json = v_state,
      completed_at = NOW(),
      updated_at = NOW()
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
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'TRANSACTION_FAILED',
      'message', 'Booking transaction failed'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) FROM anon;
REVOKE ALL ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_workflow_booking(UUID, UUID, TEXT, BOOLEAN, BOOLEAN) TO service_role;