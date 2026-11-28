import type { ToolContext } from "@/lib/tools/context";
import type { RecoveryAssignment } from "@/lib/tools/logic/recovery";
import type { StrategyMetrics } from "@/lib/tools/logic/recovery-strategies";
import { loadSchedulingSnapshot } from "@/lib/tools/scheduling-snapshot";
import {
  hasSchedulingConflict,
  slotWithinShift,
  technicianHasSkills,
} from "@/lib/tools/logic/scheduling";
import type { AppointmentRow, ServiceRow } from "@/types/database";

export type RecoverySupervisorFinding = {
  code: string;
  message: string;
};

export type RecoverySupervisorResult = {
  decision: "accept" | "reject";
  summary: string;
  findings: RecoverySupervisorFinding[];
  financialReconciled: boolean;
  accountedAppointmentIds: string[];
};

export async function runRecoverySupervisorValidation(
  ctx: ToolContext,
  params: {
    affectedAppointmentIds: string[];
    assignments: RecoveryAssignment[];
    metrics: StrategyMetrics;
    disruptedTechnicianId: string;
  },
): Promise<RecoverySupervisorResult> {
  const findings: RecoverySupervisorFinding[] = [];
  const accounted = new Set<string>();

  for (const id of params.affectedAppointmentIds) {
    accounted.add(id);
  }

  for (const a of params.assignments) {
    accounted.delete(a.appointmentId);
    if (a.unresolved && a.toTechnicianId) {
      findings.push({
        code: "UNRESOLVED_CONFLICT",
        message: `Appointment ${a.appointmentId} marked unresolved but has technician.`,
      });
    }
    if (!a.unresolved && !a.toTechnicianId) {
      findings.push({
        code: "MISSING_TECH",
        message: `Appointment ${a.appointmentId} needs technician or unresolved flag.`,
      });
    }
  }

  if (accounted.size > 0) {
    findings.push({
      code: "MISSING_ASSIGNMENT",
      message: `${accounted.size} affected appointment(s) not in plan.`,
    });
  }

  const unresolvedFromMetrics = params.metrics.unresolvedCount;
  const unresolvedFromPlan = params.assignments.filter((a) => a.unresolved).length;
  if (unresolvedFromMetrics !== unresolvedFromPlan) {
    findings.push({
      code: "METRIC_MISMATCH",
      message: "Unresolved count does not match assignments.",
    });
  }

  let preserved = 0;
  let atRisk = 0;
  const [{ data: apptRows }, snapshot] = await Promise.all([
    ctx.client
      .from("appointments")
      .select("id, quoted_price_cents, service_id, scheduled_start, scheduled_end, status, technician_id")
      .eq("demo_session_id", ctx.demoSessionId)
      .in("id", params.assignments.map((a) => a.appointmentId)),
    loadSchedulingSnapshot(ctx),
  ]);

  const appts = (apptRows ?? []) as AppointmentRow[];
  const serviceIds = [...new Set(appts.map((a) => a.service_id))];
  const { data: services } = await ctx.client
    .from("services")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .in("id", serviceIds.length ? serviceIds : ["00000000-0000-0000-0000-000000000000"]);
  const serviceById = new Map(((services ?? []) as ServiceRow[]).map((s) => [s.id, s]));

  const { data: disruptions } = await ctx.client
    .from("disruptions")
    .select("technician_id")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("status", "active");
  const disrupted = new Set((disruptions ?? []).map((d) => d.technician_id as string));

  const virtualByTech = new Map<string, AppointmentRow[]>();
  for (const [techId, list] of snapshot.appointmentsByTech) {
    virtualByTech.set(techId, [...list]);
  }

  for (const a of params.assignments) {
    const appt = appts.find((x) => x.id === a.appointmentId);
    if (!appt) {
      findings.push({ code: "APPOINTMENT_SCOPE", message: `Unknown appointment ${a.appointmentId}` });
      continue;
    }
    atRisk += appt.quoted_price_cents;
    if (a.unresolved) continue;
    preserved += appt.quoted_price_cents;
    if (!a.toTechnicianId || !a.newStart || !a.newEnd) continue;

    if (a.toTechnicianId === params.disruptedTechnicianId) {
      findings.push({
        code: "DISRUPTED_TECH",
        message: `Cannot assign to disrupted technician for ${a.appointmentId}.`,
      });
    }
    if (disrupted.has(a.toTechnicianId)) {
      findings.push({ code: "ACTIVE_DISRUPTION", message: `Technician unavailable for ${a.appointmentId}.` });
    }

    const tech = snapshot.technicians.find((t) => t.id === a.toTechnicianId);
    if (!tech || tech.status !== "active") {
      findings.push({ code: "TECH_INACTIVE", message: `Inactive technician for ${a.appointmentId}.` });
    }

    const svc = serviceById.get(appt.service_id);
    const skills = snapshot.skillsByTech.get(a.toTechnicianId) ?? [];
    if (svc && !technicianHasSkills(skills, svc.required_skills ?? [])) {
      findings.push({ code: "SKILL_MISMATCH", message: `Skills missing for ${a.appointmentId}.` });
    }

    const slotStart = new Date(a.newStart);
    const slotEnd = new Date(a.newEnd);
    const shifts = snapshot.shiftsByTech.get(a.toTechnicianId) ?? [];
    if (!slotWithinShift(slotStart, slotEnd, shifts)) {
      findings.push({ code: "OUTSIDE_SHIFT", message: `Shift violation for ${a.appointmentId}.` });
    }

    const existing = virtualByTech.get(a.toTechnicianId) ?? [];
    if (hasSchedulingConflict(slotStart, slotEnd, existing, a.appointmentId)) {
      findings.push({ code: "PLAN_OVERLAP", message: `In-plan overlap for ${a.appointmentId}.` });
    }

    existing.push({
      ...appt,
      technician_id: a.toTechnicianId,
      scheduled_start: a.newStart,
      scheduled_end: a.newEnd,
      status: "scheduled",
    });
    virtualByTech.set(a.toTechnicianId, existing);
  }

  const financialReconciled =
    params.metrics.scheduledValueAtRiskCents === atRisk &&
    params.metrics.scheduledValuePreservedCents === preserved;

  if (!financialReconciled) {
    findings.push({
      code: "FINANCE_MISMATCH",
      message: "Plan metrics do not match appointment quoted values.",
    });
  }

  const decision = findings.length === 0 ? "accept" : "reject";
  return {
    decision,
    summary:
      decision === "accept"
        ? "All assignments verified against skills, shifts, disruptions, and overlap rules."
        : `Supervisor rejected plan with ${findings.length} finding(s).`,
    findings,
    financialReconciled,
    accountedAppointmentIds: params.assignments.map((a) => a.appointmentId),
  };
}