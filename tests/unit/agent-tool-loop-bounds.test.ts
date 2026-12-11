import { describe, expect, it } from "vitest";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import {
  findPriorSuccessfulToolAudit,
  intakeEvidenceSufficient,
  shouldForceStructuredOnlyTurn,
  stableToolCallKey,
  triageEvidenceSufficient,
} from "@/lib/llm/agent-tool-loop-bounds";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

const findCustomerAudit: ToolExecutionAudit = {
  toolName: "findCustomer",
  success: true,
  durationMs: 5,
  inputHash: "a",
  inputJson: { email: "customer5@demo-texascomfort.example" },
  resultJson: { id: "x", email: "customer5@demo-texascomfort.example" },
};

describe("agent tool loop bounds", () => {
  it("detects identical tool call keys", () => {
    const key = stableToolCallKey("findCustomer", JSON.stringify({ email: "a@b.c" }));
    expect(key).toBe(stableToolCallKey("findCustomer", JSON.stringify({ email: "a@b.c" })));
  });

  it("reuses prior successful audit for duplicate fingerprint", () => {
    const audits = [findCustomerAudit];
    const prior = findPriorSuccessfulToolAudit(
      audits,
      "findCustomer",
      JSON.stringify({ email: "customer5@demo-texascomfort.example" }),
    );
    expect(prior?.success).toBe(true);
  });

  it("treats registered-address PM request as evidence-sufficient without tool audits", () => {
    const request =
      "Hi, I'm Demo Customer 5. I need AC preventive maintenance at my registered service address. Please schedule a visit next week in the morning.";
    expect(intakeEvidenceSufficient(request, [])).toBe(true);
  });

  it("treats street+email diagnostic request as evidence-sufficient", () => {
    const request = DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text;
    expect(intakeEvidenceSufficient(request, [])).toBe(true);
  });

  it("requires triage tool or explicit service code for triage evidence", () => {
    expect(triageEvidenceSufficient("AC_PM next week", [])).toBe(false);
    expect(
      triageEvidenceSufficient("AC_PM next week", [
        { ...findCustomerAudit, toolName: "getServiceDetails", inputJson: { serviceCode: "AC_PM" } },
      ]),
    ).toBe(true);
  });

  it("forces structured turn after sufficient intake evidence", () => {
    const request =
      "customer1@demo-texascomfort.example needs heating diagnostic at registered service address next week morning";
    expect(shouldForceStructuredOnlyTurn("intake", 2, request, [findCustomerAudit])).toBe(true);
    expect(shouldForceStructuredOnlyTurn("intake", 1, request, [])).toBe(false);
  });
});