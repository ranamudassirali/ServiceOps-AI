import fs from "node:fs";
import path from "node:path";

const src = path.join(
  process.cwd(),
  "supabase/migrations/20251128100008_phase5_recovery_error_classification.sql",
);
const dest = path.join(
  process.cwd(),
  "supabase/migrations/20251128100010_phase7_recovery_production_hardening.sql",
);

let s = fs.readFileSync(src, "utf8");

s = s.replace(
  /-- Phase 5[^\n]+\n[^\n]+\n/,
  `-- Phase 7 — production hardening (incremental; do not edit 000008)
-- Removes integration failure injection; post-lock affected-set check; safer client errors.

`,
);

s = s.replace(
  /\s*-- PRE-DEPLOY \(production\): remove plan_json.__integrationMutFailAfterFirst failure injection below\.\s*/g,
  "",
);

s = s.replace(
  /\s*-- Integration-only synthetic rollback probe \(must not ship to production\)\.\s*\n\s*IF v_applied >= 1 AND COALESCE\(\(v_plan\.plan_json ->> '__integrationMutFailAfterFirst'\)::BOOLEAN, FALSE\) THEN\s*\n\s*RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'mutation_phase_probe';\s*\n\s*END IF;\s*/g,
  "\n",
);

s = s.replace(
  /'message', 'Recovery mutation failed',\s*\n\s*'sqlState', SQLSTATE/g,
  "'message', 'Recovery mutation failed'",
);

const postLockCheck = `  -- Phase 7: post-lock affected-set completeness (after appointment row locks).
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
    RETURN jsonb_build_object('ok', false, 'code', 'AFFECTED_SET_STALE', 'message', 'Affected appointment appeared after planning locks');
  END IF;

`;

const marker = "  IF EXISTS (\n    SELECT 1\n    FROM pg_temp.recovery_apply_rows a";
const idx = s.lastIndexOf(marker);
if (idx < 0) {
  throw new Error("plan overlap marker not found");
}
s = `${s.slice(0, idx)}${postLockCheck}${s.slice(idx)}`;

fs.writeFileSync(dest, s);
console.log(`Wrote ${dest} (${s.length} chars)`);