import { describe, expect, it } from "vitest";

import { countTechnicianRoster, deriveRecoveryExposure, shortRunId } from "@/lib/overview/session-metrics";
import type { RecoveryWorkflowState } from "@/lib/workflows/recovery-state";

describe("countTechnicianRoster", () => {
  it("counts active roster statuses", () => {
    const counts = countTechnicianRoster([
      { status: "active" },
      { status: "active" },
      { status: "unavailable" },
      { status: "inactive" },
    ]);
    expect(counts.activeOnRoster).toBe(2);
    expect(counts.unavailable).toBe(1);
    expect(counts.inactive).toBe(1);
    expect(counts.total).toBe(4);
  });
});

describe("deriveRecoveryExposure", () => {
  it("distinguishes original exposure from remaining after apply", () => {
    const state: RecoveryWorkflowState = {
      runId: "r",
      demoSessionId: "d",
      disruptionId: "x",
      executionMode: "mock",
      status: "completed",
      stage: "done",
      replanAttempts: 0,
      impact: {
        affectedCount: 9,
        scheduledValueAtRiskCents: 118_100,
        appointmentSummaries: [],
        affectedCustomerIds: [],
        inProgressCount: 0,
      },
      strategies: [
        {
          strategyId: "customer_first",
          recoveryPlanId: "p",
          metrics: {
            affectedCount: 9,
            recoveredCount: 8,
            unresolvedCount: 1,
            scheduledValueAtRiskCents: 118_100,
            scheduledValuePreservedCents: 103_200,
            scheduledValueStillAtRiskCents: 14_900,
            averageDelayMinutes: 0,
            sameTimeReassignmentCount: 8,
            rescheduledCount: 0,
            inProgressFlagged: 0,
          },
        },
      ],
      recommendation: {
        recommendedStrategyId: "customer_first",
        rationale: "ok",
        tradeoffs: [],
        unresolvedRisks: [],
        strategiesConverged: true,
        metricsUsed: { preservedCents: 103_200, averageDelayMinutes: 0, unresolvedCount: 1 },
      },
      selectedStrategyId: "customer_first",
      execution: { applied: true, appliedCount: 8, unresolvedCount: 1 },
    };

    const summary = deriveRecoveryExposure(state);
    expect(summary?.originalDisruptionExposureCents).toBe(118_100);
    expect(summary?.remainingBookingValueAtRiskCents).toBe(14_900);
    expect(summary?.applied).toBe(true);
  });
});

describe("shortRunId", () => {
  it("truncates long ids", () => {
    expect(shortRunId("abcdef12-3456-7890-abcd-ef1234567890")).toBe("abcdef12…");
  });
});