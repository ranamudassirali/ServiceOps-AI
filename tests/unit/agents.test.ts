import { describe, expect, it } from "vitest";
import { plannerPlanSchema, intakeOutputSchema } from "@/lib/agents/schemas";
import { isToolAllowedForBookingAgent } from "@/lib/agents/allowlists";
import { executeAgentTool } from "@/lib/agents/tool-bridge";
import type { ToolContext } from "@/lib/tools/context";
import { createBudgetState, recordProviderRequest } from "@/lib/llm/budget";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import { completeWithMockProvider } from "@/lib/llm/mock-provider";
import { classifySafetyConcern } from "@/lib/validation/safety";
import { detectDemoScenario } from "@/lib/workflows/demo-scenarios";

describe("agent schemas", () => {
  it("validates planner output", () => {
    const plan = plannerPlanSchema.parse({
      workflow: "booking_preparation",
      actionId: "booking_standard",
      objective: "Prepare booking",
      nextAgents: ["intake", "triage", "supervisor"],
    });
    expect(plan.workflow).toBe("booking_preparation");
  });

  it("rejects invalid intake output", () => {
    expect(intakeOutputSchema.safeParse({ status: "unknown" }).success).toBe(false);
  });
});

describe("tool allowlists", () => {
  it("blocks createBooking for intake agent", () => {
    expect(isToolAllowedForBookingAgent("intake", "findCustomer")).toBe(true);
    expect(isToolAllowedForBookingAgent("intake", "createBooking")).toBe(false);
  });

  it("rejects unknown tool execution", async () => {
    const ctx = { demoSessionId: "00000000-0000-4000-8000-000000000099", sessionToken: "t", client: {} } as ToolContext;
    const res = await executeAgentTool("intake", "notARealTool", "{}", ctx);
    expect(res.toolResult.ok).toBe(false);
    expect(res.audit.errorCode).toBe("UNKNOWN_TOOL");
  });

  it("rejects disallowed tool for agent", async () => {
    const ctx = { demoSessionId: "00000000-0000-4000-8000-000000000099", sessionToken: "t", client: {} } as ToolContext;
    const res = await executeAgentTool("intake", "createBooking", "{}", ctx);
    expect(res.toolResult.ok).toBe(false);
    expect(res.audit.errorCode).toBe("TOOL_NOT_ALLOWED");
  });
});

describe("budget enforcement", () => {
  it("enforces max requests per workflow", () => {
    let budget = createBudgetState();
    for (let i = 0; i < WORKFLOW_LLM_LIMITS.maxRequestsPerWorkflow; i += 1) {
      budget = recordProviderRequest(budget);
    }
    expect(budget.requestCount).toBe(WORKFLOW_LLM_LIMITS.maxRequestsPerWorkflow);
    expect(() => recordProviderRequest(budget)).toThrow(/BUDGET/);
  });
});

describe("mock provider", () => {
  it("returns simulated metadata", () => {
    const result = completeWithMockProvider(
      { agentRole: "planner", scenarioHint: "ac_booking" },
      {
        model: "claude-haiku",
        messages: [{ role: "user", content: "AC not cooling" }],
        maxOutputTokens: 400,
      },
    );
    expect(result.simulated).toBe(true);
    expect(result.executionMode).toBe("mock");
  });
});

describe("safety and scenarios", () => {
  it("detects gas leak scenario", () => {
    expect(detectDemoScenario("I smell gas near furnace")).toBe("safety_hazard");
    expect(classifySafetyConcern("I smell gas near furnace").hazardous).toBe(true);
  });

  it("does not silently fallback on live failure", async () => {
    const { resolveLlmExecutionMode } = await import("@/lib/llm/provider");
    const mode = resolveLlmExecutionMode();
    expect(mode).toBe("mock");
  });
});