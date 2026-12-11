import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";
import type { ToolContext } from "@/lib/tools/context";
import { createBudgetState, recordProviderRequest } from "@/lib/llm/budget";
import * as provider from "@/lib/llm/provider";
import * as toolBridge from "@/lib/agents/tool-bridge";
import { runAgentToolLoop } from "@/lib/llm/tool-loop";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import { intakeOutputSchema } from "@/lib/agents/schemas";

const mockCtx = {
  demoSessionId: "00000000-0000-4000-8000-000000000099",
  sessionToken: "test",
  client: {},
} as unknown as ToolContext;

const intakeSchema = z.object({
  status: z.enum(["complete", "needs_clarification"]),
  missingFields: z.array(z.string()).default([]),
  problemDescription: z.string().optional(),
});

describe("tool loop live orchestration reliability (mocked provider)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("dedupes repeated findCustomer without re-executing the tool", async () => {
    const execute = vi.spyOn(toolBridge, "executeAgentTool");
    execute.mockResolvedValue({
      toolResult: { ok: true, data: { email: "customer5@demo-texascomfort.example" } },
      audit: {
        toolName: "findCustomer",
        success: true,
        durationMs: 3,
        inputHash: "h",
        inputJson: { email: "customer5@demo-texascomfort.example" },
        resultJson: { email: "customer5@demo-texascomfort.example" },
      },
    });

    const complete = vi.spyOn(provider, "completeLlm");
    complete
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "1",
              type: "function",
              function: { name: "findCustomer", arguments: '{"email":"customer5@demo-texascomfort.example"}' },
            },
          ],
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "2",
              type: "function",
              function: { name: "findCustomer", arguments: '{"email":"customer5@demo-texascomfort.example"}' },
            },
          ],
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            status: "complete",
            missingFields: [],
            problemDescription: "AC preventive maintenance",
          }),
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      });

    const request =
      "Customer5 needs preventive maintenance at registered service address next week morning";

    await runAgentToolLoop({
      role: "intake",
      model: "claude-haiku",
      systemPrompt: "intake",
      userPrompt: request,
      outputSchema: intakeSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: 640,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledTimes(3);
    const lastCall = complete.mock.calls.at(-1)?.[1];
    expect(lastCall?.tools?.length).toBeGreaterThan(0);
  });

  it("blocks new tool execution on structured-only turn while keeping tools in provider request", async () => {
    const execute = vi.spyOn(toolBridge, "executeAgentTool");
    execute.mockResolvedValue({
      toolResult: { ok: true, data: { email: "customer5@demo-texascomfort.example" } },
      audit: {
        toolName: "findCustomer",
        success: true,
        durationMs: 1,
        inputHash: "h",
        inputJson: { email: "customer5@demo-texascomfort.example" },
        resultJson: { email: "customer5@demo-texascomfort.example" },
      },
    });

    const toolTurn = (id: string) => ({
      executionMode: "live" as const,
      model: "claude-haiku",
      finishReason: "tool_calls",
      message: {
        role: "assistant" as const,
        content: null,
        tool_calls: [
          {
            id,
            type: "function" as const,
            function: {
              name: "findCustomer",
              arguments: '{"email":"customer5@demo-texascomfort.example"}',
            },
          },
        ],
      },
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
    });

    vi.spyOn(provider, "completeLlm")
      .mockResolvedValueOnce(toolTurn("1"))
      .mockResolvedValueOnce(toolTurn("2"))
      .mockResolvedValueOnce(toolTurn("3"))
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            status: "complete",
            missingFields: [],
            problemDescription: "Preventive maintenance",
          }),
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      });

    const request =
      "customer5@demo-texascomfort.example needs preventive maintenance at registered service address next week morning";

    await runAgentToolLoop({
      role: "intake",
      model: "claude-haiku",
      systemPrompt: "intake",
      userPrompt: request,
      outputSchema: intakeSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: 640,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    const complete = vi.mocked(provider.completeLlm);
    for (const call of complete.mock.calls) {
      expect(call[1]?.tools?.length).toBeGreaterThan(0);
    }
  });

  it("parses intake with empty address after successful lookup", async () => {
    vi.spyOn(toolBridge, "executeAgentTool").mockResolvedValue({
      toolResult: { ok: true, data: {} },
      audit: {
        toolName: "findCustomer",
        success: true,
        durationMs: 1,
        inputHash: "h",
        inputJson: { email: "customer5@demo-texascomfort.example" },
        resultJson: {},
      },
    });
    vi.spyOn(provider, "completeLlm")
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "1",
              type: "function",
              function: { name: "findCustomer", arguments: '{"email":"customer5@demo-texascomfort.example"}' },
            },
          ],
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            status: "complete",
            address: {},
            missingFields: [],
            problemDescription: "AC preventive maintenance",
          }),
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      });

    const parsed = await runAgentToolLoop({
      role: "intake",
      model: "claude-haiku",
      systemPrompt: "intake",
      userPrompt: "registered service address next week morning AC maintenance",
      outputSchema: intakeOutputSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: 640,
    });

    expect(parsed.output.status).toBe("complete");
    expect(parsed.output.address).toBeUndefined();
  });

  it("retries invalid JSON once then succeeds", async () => {
    vi.spyOn(provider, "completeLlm")
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: { role: "assistant", content: "not-json" },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            status: "complete",
            missingFields: [],
            problemDescription: "Heating diagnostic",
          }),
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      });

    const result = await runAgentToolLoop({
      role: "intake",
      model: "claude-haiku",
      systemPrompt: "intake",
      userPrompt:
        "customer1@demo-texascomfort.example needs heating diagnostic at 101 Main Street Dallas TX 75201 next week morning",
      outputSchema: intakeSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: 640,
    });

    expect(result.output.status).toBe("complete");
  });

  it("throws workflow budget error when request cap is exhausted", async () => {
    let budget = createBudgetState();
    for (let i = 0; i < WORKFLOW_LLM_LIMITS.maxRequestsPerWorkflow; i += 1) {
      budget = recordProviderRequest(budget, { promptTokens: 1, completionTokens: 1, totalTokens: 2 });
    }

    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "live",
      model: "claude-haiku",
      finishReason: "stop",
      message: { role: "assistant", content: "{}" },
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
    });

    await expect(
      runAgentToolLoop({
        role: "planner",
        model: "claude-sonnet-5-5",
        systemPrompt: "planner",
        userPrompt: "test",
        outputSchema: z.object({
          workflow: z.literal("booking_preparation"),
          actionId: z.enum(["booking_standard"]),
          objective: z.string(),
          nextAgents: z.array(z.string()),
        }),
        toolCtx: mockCtx,
        budget,
        maxOutputTokens: 200,
      }),
    ).rejects.toThrow("WORKFLOW_LLM_BUDGET_EXCEEDED");
  });

  it("dedupes repeated listServiceCatalog during triage", async () => {
    const execute = vi.spyOn(toolBridge, "executeAgentTool");
    execute.mockResolvedValue({
      toolResult: { ok: true, data: [{ code: "AC_PM", name: "AC PM" }] },
      audit: {
        toolName: "listServiceCatalog",
        success: true,
        durationMs: 2,
        inputHash: "h",
        inputJson: {},
        resultJson: [{ code: "AC_PM" }],
      },
    });

    vi.spyOn(provider, "completeLlm")
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            { id: "1", type: "function", function: { name: "listServiceCatalog", arguments: "{}" } },
          ],
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            { id: "2", type: "function", function: { name: "listServiceCatalog", arguments: "{}" } },
          ],
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
      .mockResolvedValueOnce({
        executionMode: "live",
        model: "claude-haiku",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: JSON.stringify({
            serviceCode: "AC_PM",
            urgency: "normal",
            decisionSummary: "Preventive maintenance",
          }),
        },
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      });

    const triageSchema = z.object({
      serviceCode: z.string(),
      urgency: z.enum(["low", "normal", "high", "emergency"]),
      decisionSummary: z.string(),
    });

    await runAgentToolLoop({
      role: "triage",
      model: "claude-haiku",
      systemPrompt: "triage",
      userPrompt: "customer requests AC preventive maintenance next week",
      outputSchema: triageSchema,
      toolCtx: mockCtx,
      budget: createBudgetState(),
      maxOutputTokens: 640,
    });

    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("throws AgentParseError when tool loop exceeds iterations", async () => {
    vi.spyOn(provider, "completeLlm").mockResolvedValue({
      executionMode: "live",
      model: "claude-haiku",
      finishReason: "tool_calls",
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "x",
            type: "function",
            function: { name: "findCustomer", arguments: '{"email":"nope@demo-texascomfort.example"}' },
          },
        ],
      },
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
    });

    vi.spyOn(toolBridge, "executeAgentTool").mockResolvedValue({
      toolResult: { ok: true, data: null },
      audit: {
        toolName: "findCustomer",
        success: false,
        durationMs: 1,
        inputHash: "h",
        inputJson: { email: "nope@demo-texascomfort.example" },
        resultJson: null,
      },
    });

    await expect(
      runAgentToolLoop({
        role: "intake",
        model: "claude-haiku",
        systemPrompt: "intake",
        userPrompt: "someone needs service",
        outputSchema: intakeSchema,
        toolCtx: mockCtx,
        budget: createBudgetState(),
        maxOutputTokens: 640,
      }),
    ).rejects.toThrow("AGENT_TOOL_LOOP_EXCEEDED:intake");
  });
});