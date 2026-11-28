import type { AppointmentRow } from "@/types/database";

export type RecoveryAssignment = {
  appointmentId: string;
  fromTechnicianId: string;
  toTechnicianId: string | null;
  newStart?: string;
  newEnd?: string;
  unresolved: boolean;
  reason?: string;
  sameTimeReassignment?: boolean;
  humanIntervention?: boolean;
};

export type RecoveryPlanPayload = {
  disruptionId: string;
  strategyId?: string;
  planVersion?: number;
  assignments: RecoveryAssignment[];
  metrics?: Record<string, unknown>;
  baseline?: Record<
    string,
    { technicianId: string; start: string; end: string; status: string; quotedPriceCents: number }
  >;
};

export function findAffectedAppointments(
  appointments: AppointmentRow[],
  technicianId: string,
  unavailableFrom: Date,
  unavailableUntil: Date | null,
): AppointmentRow[] {
  const until = unavailableUntil ?? new Date("2099-12-31T23:59:59Z");

  return appointments.filter((a) => {
    if (a.technician_id !== technicianId) return false;
    if (!["scheduled", "confirmed", "in_progress"].includes(a.status)) return false;
    const start = new Date(a.scheduled_start);
    const end = new Date(a.scheduled_end);
    return start < until && end > unavailableFrom;
  });
}

export function validateRecoveryAssignments(
  assignments: RecoveryAssignment[],
  approved: boolean,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!approved) {
    errors.push("Human approval is required before applying a recovery plan.");
  }
  for (const a of assignments) {
    if (a.unresolved && a.toTechnicianId) {
      errors.push(`Appointment ${a.appointmentId}: marked unresolved but has reassignment.`);
    }
    if (!a.unresolved && !a.toTechnicianId) {
      errors.push(`Appointment ${a.appointmentId}: requires technician or unresolved flag.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export type BusinessImpactMetrics = {
  scheduledRevenueRetainedCents: number;
  jobsReassigned: number;
  estimatedDelayMinutes: number;
  unresolvedJobs: number;
};

export function calculateImpactFromAssignments(
  appointments: Pick<AppointmentRow, "id" | "quoted_price_cents">[],
  assignments: RecoveryAssignment[],
): BusinessImpactMetrics {
  const byId = new Map(appointments.map((a) => [a.id, a]));
  let retained = 0;
  let reassigned = 0;
  let unresolved = 0;
  let delayMinutes = 0;

  for (const a of assignments) {
    const appt = byId.get(a.appointmentId);
    if (!appt) continue;
    if (a.unresolved) {
      unresolved += 1;
      continue;
    }
    if (a.toTechnicianId) {
      reassigned += 1;
      retained += appt.quoted_price_cents;
      if (a.newStart && !a.sameTimeReassignment) {
        delayMinutes += 30;
      }
    }
  }

  return {
    scheduledRevenueRetainedCents: retained,
    jobsReassigned: reassigned,
    estimatedDelayMinutes: delayMinutes,
    unresolvedJobs: unresolved,
  };
}