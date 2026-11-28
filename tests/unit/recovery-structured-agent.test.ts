import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createBudgetState, recordProviderRequest } from "@/lib/llm/budget";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import * as provider from "@/lib/llm/provider";
import { runRecoveryStructuredAgent } from "@/lib/workflows/recovery-structured-agent";
import {
  impactAnalysisLlmOutputSchema,
  recoveryPlannerLlmOutputSchema,
  recoverySupervisorLlmOutputSchema,
} from "@/lib/agents/recovery-schemas";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { IMPACT_ANALYSIS_JSON_EXAMPLE } from "@/lib/agents/recovery-compact";
import type { ToolContext } from "@/lib/tools/context";

const stubToolCtx = {
  client: { rpc: vi.fn() } as unknown as ToolContext["client"],
  demoSessionId: "00000000-0000-0000-0000-000000000099",
  sessionToken: "test-token",
} satisfies ToolContext;

describe("runRecoveryStructuredAgent", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses valid compact JSON in mock mode", async () => {
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("mock");
    const result = await runRecoveryStructuredAgent({
      role: "impact_analysis",
      outputSchema: impactAnalysisLlmOutputSchema,
      budget: createBudgetState(),
      toolCtx: stubToolCtx,
      userPrompt: JSON.stringify({ affectedCount: 3, inProgress: 1, valueAtRiskCents: 50000 }),
    });
    expect(result.output.riskSummary.length).toBeGreaterThan(0);
    expect(result.correctiveRetriesAttempted).toBe(0);
  });

  it("rejects plain text without JSON in mock mode (no corrective retry)", async () => {
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("mock");
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "mock",
      model: "claude-haiku",
      finishReason: "stop",
      message: { role: "assistant", content: "I cannot output JSON today." },
      usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
    });

    await expect(
      runRecoveryStructuredAgent({
        role: "impact_analysis",
        outputSchema: impactAnalysisLlmOutputSchema,
        budget: createBudgetState(),
        toolCtx: stubToolCtx,
        userPrompt: "{}",
      }),
    ).rejects.toBeInstanceOf(AgentParseError);
  });

  it("parses markdown-fenced JSON", async () => {
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("live");
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "live",
      model: "claude-haiku",
      finishReason: "stop",
      message: {
        role: "assistant",
        content: "```json\n" + IMPACT_ANALYSIS_JSON_EXAMPLE + "\n```",
      },
      usage: { promptTokens: 10, completionTokens: 40, totalTokens: 50 },
    });

    const result = await runRecoveryStructuredAgent({
      role: "impact_analysis",
      outputSchema: impactAnalysisLlmOutputSchema,
      budget: createBudgetState(),
      toolCtx: stubToolCtx,
      userPrompt: "{}",
    });
    expect(result.output.prioritizationNotes.length).toBeGreaterThan(0);
  });

  it("uses one corrective retry on empty live content then succeeds", async () => {
    const complete = vi.spyOn(provider, "completeLlm");
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("live");
    complete
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: { role: "assistant", content: "   " },
        usage: { promptTokens: 10, completionTokens: 0, totalTokens: 10 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: { role: "assistant", content: IMPACT_ANALYSIS_JSON_EXAMPLE },
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
      });

    const result = await runRecoveryStructuredAgent({
      role: "impact_analysis",
      outputSchema: impactAnalysisLlmOutputSchema,
      budget: createBudgetState(),
      toolCtx: stubToolCtx,
      userPrompt: JSON.stringify({ affectedCount: 2 }),
    });
    expect(complete).toHaveBeenCalledTimes(2);
    expect(result.correctiveRetriesAttempted).toBe(1);
  });

  it("maps finish_reason length to TRUNCATED_JSON after corrective budget exhausted", async () => {
    const complete = vi.spyOn(provider, "completeLlm");
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("live");
    const broken = '{"riskSummary":"x","prioritizationNotes":[';
    complete
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "length",
        message: { role: "assistant", content: broken },
        usage: { promptTokens: 10, completionTokens: 300, totalTokens: 310 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "length",
        message: { role: "assistant", content: broken },
        usage: { promptTokens: 20, completionTokens: 300, totalTokens: 320 },
      });

    try {
      await runRecoveryStructuredAgent({
        role: "impact_analysis",
        outputSchema: impactAnalysisLlmOutputSchema,
        budget: createBudgetState(),
        toolCtx: stubToolCtx,
        userPrompt: "{}",
      });
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(AgentParseError);
      if (err instanceof AgentParseError) {
        expect(err.diagnostics.category).toBe("TRUNCATED_JSON");
        expect(err.diagnostics.finishReason).toBe("length");
        expect(err.diagnostics.correctiveRetriesAttempted).toBe(1);
      }
    }
  });

  it("fails schema validation honestly in mock mode", async () => {
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("mock");
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "mock",
      model: "claude-haiku",
      finishReason: "stop",
      message: { role: "assistant", content: JSON.stringify({ riskSummary: "ok" }) },
      usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
    });

    await expect(
      runRecoveryStructuredAgent({
        role: "impact_analysis",
        outputSchema: impactAnalysisLlmOutputSchema,
        budget: createBudgetState(),
        toolCtx: stubToolCtx,
        userPrompt: "{}",
      }),
    ).rejects.toBeInstanceOf(AgentParseError);
  });

  it("enforces workflow request budget", async () => {
    let budget = createBudgetState();
    for (let i = 0; i < WORKFLOW_LLM_LIMITS.maxRequestsPerWorkflow; i += 1) {
      budget = recordProviderRequest(budget);
    }
    await expect(
      runRecoveryStructuredAgent({
        role: "impact_analysis",
        outputSchema: impactAnalysisLlmOutputSchema,
        budget,
        toolCtx: stubToolCtx,
        userPrompt: "{}",
      }),
    ).rejects.toThrow(/budget|request/i);
  });

  it("accepts live-shaped planner and supervisor JSON", async () => {
    vi.spyOn(provider, "resolveLlmExecutionMode").mockReturnValue("live");

    vi.spyOn(provider, "completeLlm").mockResolvedValueOnce({
      executionMode: "live",
      model: "claude-sonnet-5-5",
      finishReason: "stop",
      message: {
        role: "assistant",
        content: JSON.stringify({
          recommendedStrategyId: "customer_first",
          rationale: "Best SLA preservation.",
          tradeoffs: ["May defer low priority"],
          unresolvedRisks: [],
        }),
      },
      usage: { promptTokens: 20, completionTokens: 50, totalTokens: 70 },
    });

    const planner = await runRecoveryStructuredAgent({
      role: "recovery_planner",
      outputSchema: recoveryPlannerLlmOutputSchema,
      budget: createBudgetState(),
      toolCtx: stubToolCtx,
      userPrompt: JSON.stringify({ strategies: [{ id: "customer_first" }], converged: true }),
    });
    expect(planner.output.recommendedStrategyId).toBe("customer_first");

    vi.spyOn(provider, "completeLlm").mockResolvedValueOnce({
      executionMode: "live",
      model: "claude-sonnet-5-5",
      finishReason: "stop",
      message: {
        role: "assistant",
        content: JSON.stringify({
          decision: "accept",
          summary: "Validation passed.",
          findings: [],
        }),
      },
      usage: { promptTokens: 10, completionTokens: 30, totalTokens: 40 },
    });

    const supervisor = await runRecoveryStructuredAgent({
      role: "recovery_supervisor",
      outputSchema: recoverySupervisorLlmOutputSchema,
      budget: createBudgetState(),
      toolCtx: stubToolCtx,
      userPrompt: JSON.stringify({ validationPassed: true, findingCount: 0 }),
    });
    expect(supervisor.output.decision).toBe("accept");
  });
});