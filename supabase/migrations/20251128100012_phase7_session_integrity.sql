-- Phase 7.1 — additional cross-session consistency triggers

CREATE OR REPLACE FUNCTION public.enforce_disruption_session_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_session UUID;
BEGIN
  SELECT demo_session_id INTO v_session FROM public.technicians WHERE id = NEW.technician_id;
  IF v_session IS DISTINCT FROM NEW.demo_session_id THEN
    RAISE EXCEPTION 'DISRUPTION_TECH_SESSION_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_disruptions_session_consistency ON public.disruptions;
CREATE TRIGGER trg_disruptions_session_consistency
  BEFORE INSERT OR UPDATE ON public.disruptions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_disruption_session_consistency();

CREATE OR REPLACE FUNCTION public.enforce_recovery_plan_session_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_session UUID;
BEGIN
  IF NEW.disruption_id IS NOT NULL THEN
    SELECT demo_session_id INTO v_session FROM public.disruptions WHERE id = NEW.disruption_id;
    IF v_session IS DISTINCT FROM NEW.demo_session_id THEN
      RAISE EXCEPTION 'PLAN_DISRUPTION_SESSION_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.workflow_run_id IS NOT NULL THEN
    SELECT demo_session_id INTO v_session FROM public.workflow_runs WHERE id = NEW.workflow_run_id;
    IF v_session IS DISTINCT FROM NEW.demo_session_id THEN
      RAISE EXCEPTION 'PLAN_WORKFLOW_SESSION_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recovery_plans_session_consistency ON public.recovery_plans;
CREATE TRIGGER trg_recovery_plans_session_consistency
  BEFORE INSERT OR UPDATE ON public.recovery_plans
  FOR EACH ROW EXECUTE FUNCTION public.enforce_recovery_plan_session_consistency();

CREATE OR REPLACE FUNCTION public.enforce_notification_session_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_session UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT demo_session_id INTO v_session FROM public.customers WHERE id = NEW.customer_id;
    IF v_session IS DISTINCT FROM NEW.demo_session_id THEN
      RAISE EXCEPTION 'NOTIFICATION_CUSTOMER_SESSION_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_session_consistency ON public.notifications;
CREATE TRIGGER trg_notifications_session_consistency
  BEFORE INSERT OR UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.enforce_notification_session_consistency();

CREATE OR REPLACE FUNCTION public.enforce_llm_reservation_session_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_session UUID;
BEGIN
  IF NEW.demo_session_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.workflow_run_id IS NOT NULL THEN
    SELECT demo_session_id INTO v_session FROM public.workflow_runs WHERE id = NEW.workflow_run_id;
    IF v_session IS DISTINCT FROM NEW.demo_session_id THEN
      RAISE EXCEPTION 'LLM_RESERVATION_WORKFLOW_SESSION_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_llm_reservations_session_consistency ON public.llm_budget_reservations;
CREATE TRIGGER trg_llm_reservations_session_consistency
  BEFORE INSERT OR UPDATE ON public.llm_budget_reservations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_llm_reservation_session_consistency();

CREATE OR REPLACE FUNCTION public.preflight_phase7_session_integrity()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bad_reservations INTEGER;
  v_bad_leases INTEGER;
BEGIN
  SELECT COUNT(*)::INTEGER INTO v_bad_reservations
  FROM public.llm_budget_reservations r
  JOIN public.workflow_runs w ON w.id = r.workflow_run_id
  WHERE r.demo_session_id IS NOT NULL
    AND r.workflow_run_id IS NOT NULL
    AND r.demo_session_id IS DISTINCT FROM w.demo_session_id;

  SELECT COUNT(*)::INTEGER INTO v_bad_leases
  FROM public.workflow_execution_leases l
  JOIN public.workflow_runs w ON w.id = l.workflow_run_id
  WHERE l.demo_session_id IS DISTINCT FROM w.demo_session_id;

  IF v_bad_reservations > 0 OR v_bad_leases > 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INTEGRITY_VIOLATIONS',
      'llmReservationMismatches', v_bad_reservations,
      'workflowLeaseMismatches', v_bad_leases
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'code', 'INTEGRITY_OK');
END;
$$;

REVOKE ALL ON FUNCTION public.preflight_phase7_session_integrity() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.preflight_phase7_session_integrity() FROM anon;
REVOKE ALL ON FUNCTION public.preflight_phase7_session_integrity() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.preflight_phase7_session_integrity() TO service_role;