import {
  applyRecoveryPlanInputSchema,
  generateRecoveryCandidatesInputSchema,
  getAffectedAppointmentsInputSchema,
  markTechnicianUnavailableInputSchema,
  validateRecoveryPlanInputSchema,
} from "@/lib/validation/tools";
import {
  findAffectedAppointments,
  validateRecoveryAssignments,
  type RecoveryAssignment,
  type RecoveryPlanPayload,
} from "@/lib/tools/logic/recovery";
import { hasSchedulingConflict, technicianHasSkills, slotWithinShift } from "@/lib/tools/logic/scheduling";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type {
  AppointmentRow,
  DisruptionRow,
  RecoveryPlanRow,
  TechnicianShiftRow,
  TechnicianSkillRow,
} from "@/types/database";

export async function markTechnicianUnavailable(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<DisruptionRow>> {
  const parsed = markTechnicianUnavailableInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const { data: existing } = await ctx.client
    .from("disruptions")
    .select("id")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("technician_id", parsed.data.technicianId)
    .eq("status", "active")
    .maybeSingle();
  if (existing) {
    return { ok: false, errors: [{ code: "ACTIVE_DISRUPTION_EXISTS", message: "Technician already has an active disruption." }] };
  }

  const { data: disruption, error: disErr } = await ctx.client
    .from("disruptions")
    .insert({
      demo_session_id: ctx.demoSessionId,
      technician_id: parsed.data.technicianId,
      reason: parsed.data.reason,
      unavailable_from: parsed.data.unavailableFrom,
      unavailable_until: parsed.data.unavailableUntil ?? null,
      status: "active",
    })
    .select("*")
    .single();
  if (disErr) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: disErr.message }] };
  }

  await ctx.client
    .from("technicians")
    .update({ status: "unavailable", updated_at: new Date().toISOString() })
    .eq("id", parsed.data.technicianId)
    .eq("demo_session_id", ctx.demoSessionId);

  return { ok: true, data: disruption as DisruptionRow };
}

export async function getAffectedAppointments(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<AppointmentRow[]>> {
  const parsed = getAffectedAppointmentsInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const from = new Date(parsed.data.from);
  const until = parsed.data.until ? new Date(parsed.data.until) : null;

  const { data, error } = await ctx.client
    .from("appointments")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("technician_id", parsed.data.technicianId);
  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }

  const affected = findAffectedAppointments(
    (data ?? []) as AppointmentRow[],
    parsed.data.technicianId,
    from,
    until,
  );
  return { ok: true, data: affected };
}

async function pickAlternateTechnician(
  ctx: ToolContext,
  appt: AppointmentRow,
  excludeTechnicianId: string,
): Promise<string | null> {
  const { data: service } = await ctx.client
    .from("services")
    .select("required_skills")
    .eq("id", appt.service_id)
    .single();
  const required = (service?.required_skills ?? []) as string[];

  const { data: techs } = await ctx.client
    .from("technicians")
    .select("id")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("status", "active")
    .neq("id", excludeTechnicianId);

  const slotStart = new Date(appt.scheduled_start);
  const slotEnd = new Date(appt.scheduled_end);

  for (const tech of techs ?? []) {
    const { data: skills } = await ctx.client
      .from("technician_skills")
      .select("*")
      .eq("technician_id", tech.id);
    if (!technicianHasSkills((skills ?? []) as TechnicianSkillRow[], required)) continue;

    const { data: shifts } = await ctx.client
      .from("technician_shifts")
      .select("*")
      .eq("technician_id", tech.id);
    if (!slotWithinShift(slotStart, slotEnd, (shifts ?? []) as TechnicianShiftRow[])) continue;

    const { data: appts } = await ctx.client
      .from("appointments")
      .select("scheduled_start, scheduled_end, status, id")
      .eq("technician_id", tech.id);
    if (hasSchedulingConflict(slotStart, slotEnd, (appts ?? []) as AppointmentRow[])) continue;

    return tech.id as string;
  }
  return null;
}

export async function generateRecoveryCandidates(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<RecoveryPlanRow>> {
  const parsed = generateRecoveryCandidatesInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const { data: disruption, error } = await ctx.client
    .from("disruptions")
    .select("*")
    .eq("id", parsed.data.disruptionId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (error || !disruption) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Disruption not found." }] };
  }

  const affectedRes = await getAffectedAppointments(ctx, {
    technicianId: disruption.technician_id,
    from: disruption.unavailable_from,
    until: disruption.unavailable_until ?? undefined,
  });
  if (!affectedRes.ok) return affectedRes;

  const assignments: RecoveryAssignment[] = [];
  for (const appt of affectedRes.data) {
    const alt = await pickAlternateTechnician(ctx, appt, disruption.technician_id);
    assignments.push({
      appointmentId: appt.id,
      fromTechnicianId: disruption.technician_id,
      toTechnicianId: alt,
      newStart: appt.scheduled_start,
      newEnd: appt.scheduled_end,
      unresolved: alt == null,
      reason: alt ? undefined : "No qualified alternate technician available.",
    });
  }

  assignments.sort((a, b) => (a.unresolved === b.unresolved ? 0 : a.unresolved ? -1 : 1));

  const planPayload: RecoveryPlanPayload = {
    disruptionId: disruption.id,
    assignments,
  };

  const { data: plan, error: planErr } = await ctx.client
    .from("recovery_plans")
    .insert({
      demo_session_id: ctx.demoSessionId,
      disruption_id: disruption.id,
      status: "proposed",
      plan_json: planPayload,
      impact_json: {},
    })
    .select("*")
    .single();
  if (planErr) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: planErr.message }] };
  }

  return { ok: true, data: plan as RecoveryPlanRow };
}

export async function validateRecoveryPlan(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<{ valid: boolean; errors: string[] }>> {
  const parsed = validateRecoveryPlanInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const { data: plan, error } = await ctx.client
    .from("recovery_plans")
    .select("*")
    .eq("id", parsed.data.recoveryPlanId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (error || !plan) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Recovery plan not found." }] };
  }

  const payload = plan.plan_json as RecoveryPlanPayload;
  const { data: approval } = await ctx.client
    .from("approvals")
    .select("status")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("subject_type", "recovery_plan")
    .eq("subject_id", plan.id)
    .eq("status", "approved")
    .maybeSingle();

  const structural = validateRecoveryAssignments(
    payload.assignments ?? [],
    approval?.status === "approved",
  );
  if (!approval) {
    structural.errors.push("No approved approval record for this recovery plan.");
    structural.valid = false;
  }

  for (const a of payload.assignments ?? []) {
    if (a.unresolved || !a.toTechnicianId) continue;
    const slotStart = new Date(a.newStart ?? "");
    const slotEnd = new Date(a.newEnd ?? "");
    const { data: appts } = await ctx.client
      .from("appointments")
      .select("scheduled_start, scheduled_end, status, id")
      .eq("technician_id", a.toTechnicianId)
      .eq("demo_session_id", ctx.demoSessionId);
    const list = ((appts ?? []) as AppointmentRow[]).filter((x) => x.id !== a.appointmentId);
    if (hasSchedulingConflict(slotStart, slotEnd, list, a.appointmentId)) {
      structural.errors.push(`Conflict detected for reassignment to appointment ${a.appointmentId}.`);
      structural.valid = false;
    }
  }

  return { ok: true, data: structural };
}

export async function applyRecoveryPlan(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<{ applied: number; unresolved: number }>> {
  const parsed = applyRecoveryPlanInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const { invokeApplyRecoveryPlanTransactional } = await import("@/lib/db/recovery-rpc");
  const { data: planRow } = await ctx.client
    .from("recovery_plans")
    .select("workflow_run_id, plan_version")
    .eq("id", parsed.data.recoveryPlanId)
    .maybeSingle();
  if (planRow?.workflow_run_id) {
    const rpc = await invokeApplyRecoveryPlanTransactional(ctx.client, {
      demoSessionId: ctx.demoSessionId,
      workflowRunId: planRow.workflow_run_id as string,
      recoveryPlanId: parsed.data.recoveryPlanId,
      approvalId: parsed.data.approvalId,
      idempotencyKey: `tool-apply-${parsed.data.recoveryPlanId.slice(0, 8)}-${parsed.data.approvalId.slice(0, 8)}`,
      planVersion: (planRow.plan_version as number) ?? 1,
    });
    if (rpc.ok) {
      return { ok: true, data: { applied: rpc.applied ?? 0, unresolved: rpc.unresolved ?? 0 } };
    }
    if (rpc.code !== "RPC_NOT_DEPLOYED") {
      return { ok: false, errors: [{ code: rpc.code, message: rpc.message }] };
    }
  }

  const { data: approval } = await ctx.client
    .from("approvals")
    .select("*")
    .eq("id", parsed.data.approvalId)
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("status", "approved")
    .maybeSingle();
  if (!approval || approval.subject_id !== parsed.data.recoveryPlanId) {
    return { ok: false, errors: [{ code: "APPROVAL_REQUIRED", message: "Valid approval required." }] };
  }

  const check = await validateRecoveryPlan(ctx, { recoveryPlanId: parsed.data.recoveryPlanId });
  if (!check.ok) return check;
  if (!check.data.valid) {
    return { ok: false, errors: check.data.errors.map((m) => ({ code: "INVALID_PLAN", message: m })) };
  }

  const { data: plan } = await ctx.client
    .from("recovery_plans")
    .select("*")
    .eq("id", parsed.data.recoveryPlanId)
    .single();
  const payload = plan?.plan_json as RecoveryPlanPayload;
  let applied = 0;
  let unresolved = 0;

  for (const a of payload.assignments ?? []) {
    if (a.unresolved || !a.toTechnicianId) {
      unresolved += 1;
      continue;
    }
    const { error: updErr } = await ctx.client
      .from("appointments")
      .update({
        technician_id: a.toTechnicianId,
        scheduled_start: a.newStart,
        scheduled_end: a.newEnd,
        status: "rescheduled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", a.appointmentId)
      .eq("demo_session_id", ctx.demoSessionId);
    if (updErr) {
      return { ok: false, errors: [{ code: "DB_ERROR", message: updErr.message }] };
    }
    applied += 1;
  }

  await ctx.client
    .from("recovery_plans")
    .update({ status: unresolved > 0 ? "partial" : "applied", updated_at: new Date().toISOString() })
    .eq("id", parsed.data.recoveryPlanId);

  return { ok: true, data: { applied, unresolved } };
}