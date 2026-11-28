import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd());
const srcPath = join(
  root,
  "supabase/migrations/20251127100005_phase4_booking_rpc_hardening.sql",
);
const outPath = join(
  root,
  "supabase/migrations/20251128100014_phase7_schedule_locks.sql",
);

const lockLine =
  "  PERFORM pg_advisory_xact_lock(hashtext('serviceops_schedule:' || p_demo_session_id::TEXT));\n\n";

const header = `-- Phase 7.2 — session schedule transaction locks (booking RPC + row triggers)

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

`;

let src = readFileSync(srcPath, "utf8");
const earlyMarker =
  "  IF p_decline IS NOT TRUE AND p_customer_confirmed IS NOT TRUE THEN";
if (!src.includes(earlyMarker)) {
  throw new Error("booking RPC marker not found");
}
if (!src.includes("serviceops_schedule:")) {
  src = src.replace(
    earlyMarker,
    `${earlyMarker}\n\n${lockLine}`,
  );
}

writeFileSync(outPath, header + src, "utf8");
console.log("Wrote", outPath);