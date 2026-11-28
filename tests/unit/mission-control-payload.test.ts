import { describe, expect, it } from "vitest";
import { buildMissionControlStatusPayload } from "@/lib/workflows/mission-control-payload";
import type { WorkflowRunRecord } from "@/lib/workflows/workflow-run-read";

describe("buildMissionControlStatusPayload", () => {
  it("builds recovery payload without booking budget", () => {
    const run: WorkflowRunRecord = {
      id: "00000000-0000-4000-8000-000000000099",
      status: "completed",
      workflow_type: "recovery",
      started_at: new Date().toISOString(),
      state_json: {
        runId: "00000000-0000-4000-8000-000000000099",
        demoSessionId: "00000000-0000-4000-8000-000000000088",
        disruptionId: "00000000-0000-4000-8000-000000000077",
        executionMode: "live",
        status: "completed",
        stage: "completed",
        replanAttempts: 0,
        recommendation: { recommendedStrategyId: "customer_first", rationale: "x", strategiesConverged: true, tradeoffs: [], unresolvedRisks: [], metricsUsed: { preservedCents: 1, averageDelayMinutes: 0, unresolvedCount: 0 } },
        execution: { applied: true, appliedCount: 8, unresolvedCount: 1 },
      },
    };
    const payload = buildMissionControlStatusPayload(run);
    expect(payload.workflowType).toBe("recovery");
    expect(payload.strategiesConvergedAuthoritative).toBe(true);
    expect(payload.execution?.appliedCount).toBe(8);
  });
});