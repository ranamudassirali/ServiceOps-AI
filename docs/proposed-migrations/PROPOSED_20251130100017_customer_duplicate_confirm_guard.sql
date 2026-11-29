-- =============================================================================
-- STATUS: PROPOSED / UNVERIFIED — NOT DEPLOYMENT-READY
-- Location: docs/proposed-migrations/ (excluded from Supabase apply pipeline)
-- This draft has NOT been applied or regression-tested against a live database clone.
-- Do NOT run on shared demo, staging, or production Supabase.
-- =============================================================================
--
-- Depends on (already applied): 20251127100004_phase4_transactional_booking.sql,
--   20251128100014_phase7_schedule_locks.sql
--
-- Purpose: close TOCTOU between app duplicate SELECT and INSERT when two workflows confirm
-- concurrently for the same customer, service, normalized address, and overlapping window
-- (possibly different technicians).
--
-- Concurrency guarantees (when applied as part of confirm_workflow_booking):
--   1. Existing pg_advisory_xact_lock(serviceops_schedule:{session}) serializes all confirms
--      and appointment mutations in the session within one transaction.
--   2. workflow_runs row FOR UPDATE prevents double-commit on the same run.
--   3. NEW: customer duplicate EXISTS check runs after technician overlap checks and before
--      INSERT, still inside the same transaction and session lock.
--   4. Technician GiST exclusion constraint remains the backstop for same-tech overlap.
--
-- Rollback: re-apply 20251128100014 confirm_workflow_booking body without the customer block
-- (restore from migration file) and DROP FUNCTION serviceops_address_match_key.

CREATE OR REPLACE FUNCTION public.serviceops_address_match_key(p_address JSONB)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    lower(regexp_replace(trim(COALESCE(p_address ->> 'line1', '')), '\s+', ' ', 'g'))
    || '|'
    || lower(trim(COALESCE(p_address ->> 'city', '')))
    || '|'
    || upper(trim(COALESCE(p_address ->> 'state', '')))
    || '|'
    || left(trim(COALESCE(p_address ->> 'postalCode', '')), 5);
$$;

-- Apply the following block inside confirm_workflow_booking after technician v_conflict check
-- (SCHEDULE_CONFLICT) and before v_appt_key idempotency lookup, before INSERT:
--
--   v_proposal_address_key := public.serviceops_address_match_key(v_address);
--
--   SELECT a.id INTO v_existing_appt
--   FROM public.appointments a
--   WHERE a.demo_session_id = p_demo_session_id
--     AND a.customer_id = v_customer_id
--     AND a.service_id = v_service_id
--     AND a.status IN ('scheduled', 'confirmed', 'in_progress', 'rescheduled')
--     AND public.serviceops_address_match_key(a.address_json) = v_proposal_address_key
--     AND tstzrange(a.scheduled_start, a.scheduled_end, '[)') && tstzrange(v_slot_start, v_slot_end, '[)')
--   LIMIT 1;
--
--   IF FOUND THEN
--     RETURN jsonb_build_object(
--       'ok', false,
--       'code', 'DUPLICATE_CUSTOMER_APPOINTMENT',
--       'message', 'Customer already has an overlapping appointment for this service at this address',
--       'existingAppointmentId', v_existing_appt.id
--     );
--   END IF;
--
-- DECLARE additions: v_proposal_address_key TEXT;
--
-- Compatibility: existing rows unaffected; only rejects second concurrent insert matching app semantics.
-- Idempotency: unchanged — replay of same workflow/idempotency key still returns ALREADY_BOOKED.
-- Grants/security: inherit from existing function replacement in 000014 (SECURITY DEFINER, service_role only).

COMMENT ON FUNCTION public.serviceops_address_match_key IS 'PROPOSED — mirrors TS normalizeAddressKey for duplicate guard.';