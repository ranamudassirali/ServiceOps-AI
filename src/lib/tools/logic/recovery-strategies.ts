import type { AppointmentRow, ServiceRow } from "@/types/database";
import type { SchedulingSnapshot } from "@/lib/tools/scheduling-snapshot";
import {
  hasSchedulingConflict,
  rankTechniciansByScore,
  slotWithinShift,
  technicianHasSkills,
} from "@/lib/tools/logic/scheduling";
import { workloadScoresFromSnapshot } from "@/lib/tools/scheduling-snapshot";
import type { RecoveryAssignment, RecoveryPlanPayload } from "@/lib/tools/logic/recovery";

export const RECOVERY_STRATEGY_IDS = ["customer_first", "revenue_first", "efficiency_first"] as const;
export type RecoveryStrategyId = (typeof RECOVERY_STRATEGY_IDS)[number];

export type AffectedAppointmentContext = {
  appointment: AppointmentRow;
  service: ServiceRow;
  customerName: string;
  urgency: "low" | "normal" | "high" | "emergency";
  requiresHuman: boolean;
};

export type StrategyBuildInput = {
  disruptionId: string;
  disruptedTechnicianId: string;
  affected: AffectedAppointmentContext[];
  snapshot: SchedulingSnapshot;
  activeDisruptionTechIds: Set<string>;
  referenceDate: Date;
  maxSlotOffsets?: number;
};

export type StrategyPlanResult = {
  strategyId: RecoveryStrategyId;
  assignments: RecoveryAssignment[];
  metrics: StrategyMetrics;
  convergedSameAs?: RecoveryStrategyId;
};

export type StrategyMetrics = {
  affectedCount: number;
  recoveredCount: number;
  unresolvedCount: number;
  scheduledValueAtRiskCents: number;
  scheduledValuePreservedCents: number;
  scheduledValueStillAtRiskCents: number;
  averageDelayMinutes: number;
  sameTimeReassignmentCount: number;
  rescheduledCount: number;
  inProgressFlagged: number;
};

type VirtualSchedule = Map<string, AppointmentRow[]>;

function urgencyRank(u: AffectedAppointmentContext["urgency"]): number {
  switch (u) {
    case "emergency":
      return 4;
    case "high":
      return 3;
    case "normal":
      return 2;
    default:
      return 1;
  }
}

function cloneVirtual(snapshot: SchedulingSnapshot): VirtualSchedule {
  const map = new Map<string, AppointmentRow[]>();
  for (const [techId, list] of snapshot.appointmentsByTech) {
    map.set(techId, list.map((a) => ({ ...a })));
  }
  return map;
}

function eligibleTechnicianIds(
  input: StrategyBuildInput,
  appt: AffectedAppointmentContext,
  slotStart: Date,
  slotEnd: Date,
  virtual: VirtualSchedule,
  proposedByTech: Map<string, string[]>,
): string[] {
  const required = appt.service.required_skills ?? [];
  const ids: string[] = [];

  for (const tech of input.snapshot.technicians) {
    if (tech.id === input.disruptedTechnicianId) continue;
    if (input.activeDisruptionTechIds.has(tech.id)) continue;

    const skills = input.snapshot.skillsByTech.get(tech.id) ?? [];
    if (!technicianHasSkills(skills, required)) continue;

    const shifts = input.snapshot.shiftsByTech.get(tech.id) ?? [];
    if (!slotWithinShift(slotStart, slotEnd, shifts)) continue;

    const daily = (virtual.get(tech.id) ?? []).filter((a) => {
      const d = new Date(a.scheduled_start);
      return d.toDateString() === slotStart.toDateString();
    });
    if (daily.length >= tech.max_daily_jobs) continue;

    const existing = virtual.get(tech.id) ?? [];
  const alsoProposed = (proposedByTech.get(tech.id) ?? []).length;
    if (existing.length + alsoProposed >= tech.max_daily_jobs) continue;

    if (hasSchedulingConflict(slotStart, slotEnd, existing, appt.appointment.id)) continue;

    ids.push(tech.id);
  }

  return ids;
}

function pickTechnician(
  strategyId: RecoveryStrategyId,
  candidateIds: string[],
  snapshot: SchedulingSnapshot,
  appt: AffectedAppointmentContext,
  slotStart: Date,
  originalStart: Date,
): string | null {
  if (candidateIds.length === 0) return null;
  const scores = workloadScoresFromSnapshot(snapshot, candidateIds);
  if (strategyId === "revenue_first") {
    return rankTechniciansByScore(candidateIds, scores)[0] ?? null;
  }
  if (strategyId === "efficiency_first") {
    const sameTime = slotStart.getTime() === originalStart.getTime();
    if (sameTime) {
      const sorted = rankTechniciansByScore(candidateIds, scores);
      return sorted[0] ?? null;
    }
    return rankTechniciansByScore(candidateIds, scores)[0] ?? null;
  }
  return rankTechniciansByScore(candidateIds, scores)[0] ?? null;
}

function boundedSlotCandidates(originalStart: Date, originalEnd: Date, maxOffsets: number): Array<{ start: Date; end: Date }> {
  const duration = originalEnd.getTime() - originalStart.getTime();
  const slots: Array<{ start: Date; end: Date }> = [{ start: originalStart, end: originalEnd }];
  const stepMs = 30 * 60_000;
  for (let i = 1; i <= maxOffsets; i += 1) {
    for (const sign of [-1, 1] as const) {
      const start = new Date(originalStart.getTime() + sign * i * stepMs);
      const end = new Date(start.getTime() + duration);
      slots.push({ start, end });
    }
  }
  return slots;
}

function computeMetrics(
  affected: AffectedAppointmentContext[],
  assignments: RecoveryAssignment[],
): StrategyMetrics {
  const byId = new Map(affected.map((a) => [a.appointment.id, a]));
  let preserved = 0;
  let atRisk = 0;
  let recovered = 0;
  let unresolved = 0;
  let delayTotal = 0;
  let delayCount = 0;
  let sameTime = 0;
  let rescheduled = 0;
  let inProgress = 0;

  for (const a of assignments) {
    const ctx = byId.get(a.appointmentId);
    const price = ctx?.appointment.quoted_price_cents ?? 0;
    atRisk += price;
    if (ctx?.requiresHuman) inProgress += 1;
    if (a.unresolved) {
      unresolved += 1;
      continue;
    }
    recovered += 1;
    preserved += price;
    const orig = ctx ? new Date(ctx.appointment.scheduled_start) : null;
    const neu = a.newStart ? new Date(a.newStart) : null;
    if (orig && neu) {
      if (orig.getTime() === neu.getTime()) {
        sameTime += 1;
      } else {
        rescheduled += 1;
        const delayMin = Math.max(0, Math.round((neu.getTime() - orig.getTime()) / 60_000));
        delayTotal += delayMin;
        delayCount += 1;
      }
    }
  }

  return {
    affectedCount: assignments.length,
    recoveredCount: recovered,
    unresolvedCount: unresolved,
    scheduledValueAtRiskCents: atRisk,
    scheduledValuePreservedCents: preserved,
    scheduledValueStillAtRiskCents: atRisk - preserved,
    averageDelayMinutes: delayCount > 0 ? Math.round(delayTotal / delayCount) : 0,
    sameTimeReassignmentCount: sameTime,
    rescheduledCount: rescheduled,
    inProgressFlagged: inProgress,
  };
}

function buildOneStrategy(
  strategyId: RecoveryStrategyId,
  input: StrategyBuildInput,
): StrategyPlanResult {
  const maxOffsets = input.maxSlotOffsets ?? 4;
  const virtual = cloneVirtual(input.snapshot);
  const proposedByTech = new Map<string, string[]>();

  const ordered = [...input.affected];
  if (strategyId === "customer_first") {
    ordered.sort(
      (a, b) =>
        urgencyRank(b.urgency) - urgencyRank(a.urgency) ||
        b.appointment.quoted_price_cents - a.appointment.quoted_price_cents,
    );
  } else if (strategyId === "revenue_first") {
    ordered.sort((a, b) => b.appointment.quoted_price_cents - a.appointment.quoted_price_cents);
  } else {
    ordered.sort(
      (a, b) =>
        new Date(a.appointment.scheduled_start).getTime() - new Date(b.appointment.scheduled_start).getTime(),
    );
  }

  const assignments: RecoveryAssignment[] = [];

  for (const ctx of ordered) {
    const appt = ctx.appointment;
    if (ctx.requiresHuman) {
      assignments.push({
        appointmentId: appt.id,
        fromTechnicianId: input.disruptedTechnicianId,
        toTechnicianId: null,
        unresolved: true,
        reason: "Job in progress — requires dispatcher intervention.",
        humanIntervention: true,
      });
      continue;
    }

    const origStart = new Date(appt.scheduled_start);
    const origEnd = new Date(appt.scheduled_end);
    const slots =
      strategyId === "efficiency_first"
        ? [{ start: origStart, end: origEnd }, ...boundedSlotCandidates(origStart, origEnd, 2)]
        : strategyId === "customer_first"
          ? boundedSlotCandidates(origStart, origEnd, maxOffsets)
          : [{ start: origStart, end: origEnd }, ...boundedSlotCandidates(origStart, origEnd, maxOffsets)];

    let chosen: { techId: string; start: Date; end: Date } | null = null;

    for (const slot of slots) {
      if (slot.start < input.referenceDate) continue;
      const candidates = eligibleTechnicianIds(input, ctx, slot.start, slot.end, virtual, proposedByTech);
      const techId = pickTechnician(strategyId, candidates, input.snapshot, ctx, slot.start, origStart);
      if (!techId) continue;
      chosen = { techId, start: slot.start, end: slot.end };
      break;
    }

    if (!chosen) {
      assignments.push({
        appointmentId: appt.id,
        fromTechnicianId: input.disruptedTechnicianId,
        toTechnicianId: null,
        unresolved: true,
        reason: "No qualified replacement within policy windows.",
      });
      continue;
    }

    const row: RecoveryAssignment = {
      appointmentId: appt.id,
      fromTechnicianId: input.disruptedTechnicianId,
      toTechnicianId: chosen.techId,
      newStart: chosen.start.toISOString(),
      newEnd: chosen.end.toISOString(),
      unresolved: false,
      sameTimeReassignment: chosen.start.getTime() === origStart.getTime(),
    };
    assignments.push(row);

    const virtualList = virtual.get(chosen.techId) ?? [];
    virtualList.push({
      ...appt,
      technician_id: chosen.techId,
      scheduled_start: row.newStart!,
      scheduled_end: row.newEnd!,
      status: "scheduled",
    });
    virtual.set(chosen.techId, virtualList);
    const prop = proposedByTech.get(chosen.techId) ?? [];
    prop.push(appt.id);
    proposedByTech.set(chosen.techId, prop);
  }

  return {
    strategyId,
    assignments,
    metrics: computeMetrics(input.affected, assignments),
  };
}

function assignmentsEqual(a: RecoveryAssignment[], b: RecoveryAssignment[]): boolean {
  if (a.length !== b.length) return false;
  const sortKey = (x: RecoveryAssignment) =>
    `${x.appointmentId}:${x.toTechnicianId ?? ""}:${x.newStart ?? ""}:${x.unresolved}`;
  const sa = [...a].map(sortKey).sort();
  const sb = [...b].map(sortKey).sort();
  return sa.every((v, i) => v === sb[i]);
}

export function buildRecoveryStrategyPlans(input: StrategyBuildInput): StrategyPlanResult[] {
  const plans = RECOVERY_STRATEGY_IDS.map((id) => buildOneStrategy(id, input));
  for (let i = 0; i < plans.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (assignmentsEqual(plans[i]!.assignments, plans[j]!.assignments)) {
        plans[i]!.convergedSameAs = plans[j]!.strategyId;
      }
    }
  }
  return plans;
}

export function toRecoveryPlanPayload(
  disruptionId: string,
  strategyId: RecoveryStrategyId,
  planVersion: number,
  assignments: RecoveryAssignment[],
  metrics: StrategyMetrics,
  baseline: Record<
    string,
    { technicianId: string; start: string; end: string; status: string; quotedPriceCents: number }
  >,
): RecoveryPlanPayload {
  return {
    disruptionId,
    strategyId,
    planVersion,
    assignments,
    metrics,
    baseline,
  };
}

export function strategiesIdentical(plans: StrategyPlanResult[]): boolean {
  if (plans.length < 2) return true;
  const first = plans[0]!.assignments;
  return plans.every((p) => assignmentsEqual(p.assignments, first));
}