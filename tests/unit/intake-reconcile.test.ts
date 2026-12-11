import { describe, expect, it } from "vitest";
import type { IntakeOutput } from "@/lib/agents/schemas";
import { buildClarificationMessage, intakeRequestLooksComplete, reconcileIntakeOutput } from "@/lib/workflows/intake-reconcile";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

describe("intake reconcile", () => {
  it("marks complete request complete when model asked for clarification with empty missingFields", () => {
    const request = DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text;
    const output: IntakeOutput = {
      status: "needs_clarification",
      missingFields: [],
      address: { line1: "101 Main Street", city: "Dallas", state: "TX", postalCode: "75201" },
    };
    const reconciled = reconcileIntakeOutput(output, request, [
      {
        toolName: "findCustomer",
        success: true,
        durationMs: 1,
        inputHash: "a",
        inputJson: {},
        resultJson: {},
      },
    ]);
    expect(reconciled.status).toBe("complete");
    expect(reconciled.missingFields).toEqual([]);
  });

  it("builds specific clarification for genuinely incomplete request", () => {
    const msg = buildClarificationMessage(["customerEmailOrPhone", "serviceAddress"]);
    expect(msg).toContain("email or phone");
    expect(msg).toContain("address");
    expect(msg).not.toBe("More information is required");
  });

  it("detects complete AC diagnostic example text", () => {
    const request = DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text;
    expect(intakeRequestLooksComplete(request)).toBe(true);
  });

  it("detects Demo Customer registered-address PM request without street in text", () => {
    const request =
      "Hi, I'm Demo Customer 5. I need AC preventive maintenance at my registered service address. Please schedule a visit next week in the morning.";
    expect(intakeRequestLooksComplete(request)).toBe(true);
  });
});