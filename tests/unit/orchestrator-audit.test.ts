import { describe, expect, it } from "vitest";
import { isOrchestratorToolAllowed } from "@/lib/agents/tool-bridge";

describe("orchestrator tool audit allowlist", () => {
  it("includes pricing, scheduling, and validation tools used in proposal assembly", () => {
    expect(isOrchestratorToolAllowed("calculateServiceQuote")).toBe(true);
    expect(isOrchestratorToolAllowed("getAvailableSlots")).toBe(true);
    expect(isOrchestratorToolAllowed("getEligibleTechnicians")).toBe(true);
    expect(isOrchestratorToolAllowed("rankEligibleTechnicians")).toBe(true);
    expect(isOrchestratorToolAllowed("validateBooking")).toBe(true);
    expect(isOrchestratorToolAllowed("createBooking")).toBe(false);
  });
});