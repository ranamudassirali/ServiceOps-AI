import { describe, expect, it } from "vitest";
import { plannerPlanSchema } from "@/lib/agents/schemas";
import { bookingAgentAllowlists } from "@/lib/agents/allowlists";
import { getBookingAgentDefinition } from "@/lib/agents/definitions";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import { PLANNER_JSON_EXAMPLE } from "@/lib/agents/planner-compact";

describe("compact planner contract", () => {
  it("parses minimal planner JSON", () => {
    const value = JSON.parse(PLANNER_JSON_EXAMPLE);
    const parsed = plannerPlanSchema.safeParse(value);
    expect(parsed.success).toBe(true);
  });

  it("rejects verbose planner objective", () => {
    const parsed = plannerPlanSchema.safeParse({
      workflow: "booking_preparation",
      actionId: "booking_standard",
      objective: "x".repeat(200),
      nextAgents: ["intake"],
    });
    expect(parsed.success).toBe(false);
  });

  it("planner has no tools to limit prompt size", () => {
    expect(bookingAgentAllowlists.planner).toHaveLength(0);
  });

  it("uses reduced planner max output tokens", () => {
    const def = getBookingAgentDefinition("planner");
    expect(def.maxOutputTokens).toBe(WORKFLOW_LLM_LIMITS.plannerMaxOutputTokens);
    expect(def.maxOutputTokens).toBeLessThanOrEqual(512);
    expect(def.systemPrompt).toContain("minified JSON");
  });
});