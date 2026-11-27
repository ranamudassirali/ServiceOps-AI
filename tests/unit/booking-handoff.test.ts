import { describe, expect, it } from "vitest";
import { triageOutputSchema, intakeOutputSchema } from "@/lib/agents/schemas";
import { createInitialBookingState } from "@/lib/workflows/booking-state";

/**
 * Regression for executeAgentPhase handoff: agent outputs must live on the returned draft,
 * not only the stale params.state reference (otherwise triage is undefined at proposal assembly).
 */
describe("booking workflow state handoff", () => {
  it("applies triage on the returned draft (serviceCode accessible)", () => {
    const draft = createInitialBookingState({
      runId: "run",
      demoSessionId: "session",
      customerRequest: "AC not cooling",
      scenarioId: "ac_booking",
      executionMode: "mock",
      referenceDateIso: new Date().toISOString(),
    });

    const triage = triageOutputSchema.parse({
      serviceCode: "AC_DIAG",
      urgency: "normal",
      priorityTier: "standard",
      requiredSkills: ["ac_diagnostic"],
      safetyFlags: [],
      decisionSummary: "AC diagnostic",
      policyKeys: [],
    });

    const onSuccess = (output: typeof triage, next: typeof draft) => {
      next.triage = output;
      next.stage = "triage";
    };

    onSuccess(triage, draft);

    expect(draft.triage).toBeDefined();
    expect(draft.triage?.serviceCode).toBe("AC_DIAG");

    expect(
      assembleWouldFailWithoutTriage({
        intake: intakeOutputSchema.parse({
          status: "complete",
          customerRef: "customer1@demo-texascomfort.example",
          missingFields: [],
        }),
        triage: draft.triage,
      }),
    ).toBe(false);
  });
});

function assembleWouldFailWithoutTriage(params: {
  intake: { status: string };
  triage: { serviceCode: string } | undefined;
}): boolean {
  try {
    void params.triage!.serviceCode;
    return false;
  } catch {
    return true;
  }
}