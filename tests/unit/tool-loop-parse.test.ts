import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";
import type { ToolContext } from "@/lib/tools/context";
import { createBudgetState } from "@/lib/llm/budget";
import * as provider from "@/lib/llm/provider";
import { runAgentToolLoop } from "@/lib/llm/tool-loop";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";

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

const outputSchema = z.object({
  workflow: z.literal("booking_preparation"),
  actionId: z.enum(["booking_standard", "clarify_first", "safety_review"]),
  objective: z.string(),
  nextAgents: z.array(z.string()),
});

describe("runAgentToolLoop parse handling", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws AgentParseError on malformed JSON in mock mode without corrective retry", async () => {
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "mock",
      model: "claude-sonnet-5-5",
      finishReason: "stop",
      message: { role: "assistant", content: '{"workflow":"booking_preparation","actionId":"booking_standard","objective":"x","nextAgents":[' },
      usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
    });

    await expect(
      runAgentToolLoop({
        role: "planner",
        model: "claude-sonnet-5-5",
        systemPrompt: "test",
        userPrompt: "test",
        outputSchema,
        toolCtx: mockCtx,
        budget: createBudgetState(),
        maxOutputTokens: 500,
      }),
    ).rejects.toBeInstanceOf(AgentParseError);
  });

  it("uses one bounded corrective request in live mode", async () => {
    const complete = vi.spyOn(provider, "completeLlm");
    complete
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-sonnet-5-5",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: "not json",
        },
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-sonnet-5-5",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            workflow: "booking_preparation",
            actionId: "booking_standard",
            objective: "diagnose AC",
            nextAgents: ["intake", "triage", "supervisor"],
          }),
        },
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
      });

    const result = await runAgentToolLoop({
      role: "planner",
      model: "claude-sonnet-5-5",
      systemPrompt: "test",
      userPrompt: "test",
      outputSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: 500,
    });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(result.executionMode).toBe("live");
    expect(result.output.objective).toBe("diagnose AC");
  });

  it("retries once on finish_reason length then succeeds", async () => {
    const complete = vi.spyOn(provider, "completeLlm");
    complete
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-sonnet-5-5",
        finishReason: "length",
        message: {
          role: "assistant",
          content: '{"workflow":"booking_preparation","actionId":"booking_standard","objective":"x","nextAgents":["intake"',
        },
        usage: { promptTokens: 1, completionTokens: 500, totalTokens: 501 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-sonnet-5-5",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            workflow: "booking_preparation",
            actionId: "booking_standard",
            objective: "diagnose AC",
            nextAgents: ["intake", "triage", "supervisor"],
          }),
        },
        usage: { promptTokens: 2, completionTokens: 40, totalTokens: 42 },
      });

    const result = await runAgentToolLoop({
      role: "planner",
      model: "claude-sonnet-5-5",
      systemPrompt: "test",
      userPrompt: "test",
      outputSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: WORKFLOW_LLM_LIMITS.plannerMaxOutputTokens,
    });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(result.output.actionId).toBe("booking_standard");
  });

  it("maps finish_reason length to TRUNCATED_JSON after corrective budget exhausted", async () => {
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "live",
      model: "claude-sonnet-5-5",
      finishReason: "length",
      message: {
        role: "assistant",
        content: '{"workflow":"booking_preparation","actionId":"booking_standard","objective":"x","nextAgents":["intake"',
      },
      usage: { promptTokens: 1, completionTokens: 500, totalTokens: 501 },
    });

    await expect(
      runAgentToolLoop({
        role: "planner",
        model: "claude-sonnet-5-5",
        systemPrompt: "test",
        userPrompt: "test",
        outputSchema,
        toolCtx: mockCtx,
        budget: createBudgetState(),
        maxOutputTokens: WORKFLOW_LLM_LIMITS.plannerMaxOutputTokens,
      }),
    ).rejects.toMatchObject({
      diagnostics: {
        category: "TRUNCATED_JSON",
        finishReason: "length",
        correctiveRetriesAttempted: 1,
        configuredMaxOutputTokens: WORKFLOW_LLM_LIMITS.plannerMaxOutputTokens,
      },
    });
  });

  it("does not execute tools when tool arguments are invalid", async () => {
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "live",
      model: "claude-sonnet-5-5",
      finishReason: "tool_calls",
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "findCustomer", arguments: "{broken" },
          },
        ],
      },
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
    });

    await expect(
      runAgentToolLoop({
        role: "intake",
        model: "claude-sonnet-5-5",
        systemPrompt: "test",
        userPrompt: "customer1@demo-texascomfort.example",
        outputSchema: z.object({ status: z.literal("complete"), problemDescription: z.string() }),
        toolCtx: mockCtx,
        budget: createBudgetState(),
        maxOutputTokens: 500,
      }),
    ).rejects.toMatchObject({
      diagnostics: { category: "TOOL_ARGS_INVALID", parsingStage: "tool_call_arguments" },
    });
  });
});