import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runAgentToolLoop } from "@/lib/llm/tool-loop";
import type { ToolContext } from "@/lib/tools/context";
import { createBudgetState } from "@/lib/llm/budget";

const mockCtx = {
  demoSessionId: "00000000-0000-4000-8000-000000000099",
  sessionToken: "test",
  client: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
          single: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  },
} as unknown as ToolContext;

describe("runAgentToolLoop", () => {
  it("completes mock planner with structured output", async () => {
    const result = await runAgentToolLoop({
      role: "planner",
      model: "claude-sonnet-5-5",
      systemPrompt: "test",
      userPrompt: "customer1@demo-texascomfort.example AC not cooling",
      outputSchema: z.object({
        workflow: z.literal("booking_preparation"),
        actionId: z.enum(["booking_standard", "clarify_first", "safety_review"]),
        objective: z.string(),
        nextAgents: z.array(z.string()),
      }),
      toolCtx: mockCtx,
      budget: createBudgetState(),
      scenarioHint: "ac_booking",
      maxOutputTokens: 500,
    });

    expect(result.output.workflow).toBe("booking_preparation");
    expect(result.executionMode).toBe("mock");
    expect(result.budget.requestCount).toBeGreaterThan(0);
  });
});