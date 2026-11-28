import type { RecoveryWorkflowState } from "@/lib/workflows/recovery-state";

export type TechnicianRosterCounts = {
  activeOnRoster: number;
  unavailable: number;
  inactive: number;
  total: number;
};

export function countTechnicianRoster(technicians: Array<{ status: string }>): TechnicianRosterCounts {
  let activeOnRoster = 0;
  let unavailable = 0;
  let inactive = 0;
  for (const t of technicians) {
    if (t.status === "unavailable") unavailable += 1;
    else if (t.status === "inactive") inactive += 1;
    else if (t.status === "active") activeOnRoster += 1;
  }
  return { activeOnRoster, unavailable, inactive, total: technicians.length };
}

export type RecoveryExposureSummary = {
  /** Original disruption analysis exposure (historical). */
  originalDisruptionExposureCents: number | null;
  /** Remaining scheduled booking value still at risk after plan selection / apply. */
  remainingBookingValueAtRiskCents: number | null;
  scheduledValuePreservedCents: number | null;
  applied: boolean;
  recoveredCount: number | null;
  unresolvedCount: number | null;
};

export function deriveRecoveryExposure(state: RecoveryWorkflowState | null | undefined): RecoveryExposureSummary | null {
  if (!state?.impact) return null;

  const strategyId = state.selectedStrategyId ?? state.recommendation?.recommendedStrategyId;
  const strategyMetrics = state.strategies?.find((s) => s.strategyId === strategyId)?.metrics;

  const applied = Boolean(state.execution?.applied);
  const remaining =
    applied && strategyMetrics
      ? (strategyMetrics.scheduledValueStillAtRiskCents ?? null)
      : applied
        ? null
        : (strategyMetrics?.scheduledValueStillAtRiskCents ??
          strategyMetrics?.scheduledValueAtRiskCents ??
          null);

  return {
    originalDisruptionExposureCents: state.impact.scheduledValueAtRiskCents ?? null,
    remainingBookingValueAtRiskCents: remaining,
    scheduledValuePreservedCents: strategyMetrics?.scheduledValuePreservedCents ?? null,
    applied,
    recoveredCount: applied ? (state.execution?.appliedCount ?? strategyMetrics?.recoveredCount ?? null) : null,
    unresolvedCount: applied ? (state.execution?.unresolvedCount ?? strategyMetrics?.unresolvedCount ?? null) : null,
  };
}

export function shortRunId(runId: string): string {
  return runId.length > 12 ? `${runId.slice(0, 8)}…` : runId;
}