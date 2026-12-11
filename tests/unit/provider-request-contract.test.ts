import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { completeWithLiveProvider } from "@/lib/llm/live-provider";
import * as clientModule from "@/lib/llm/client";
import {
  assertBedrockCompatibleProviderRequest,
  conversationHasToolMessages,
  serializeProviderCompletionBody,
} from "@/lib/llm/provider-request-normalize";
import { ProviderError } from "@/lib/llm/types";
import { toolsForAgent } from "@/lib/agents/tool-bridge";

function intakeToolHistory(): ChatCompletionMessageParam[] {
  return [
    { role: "system", content: "intake" },
    { role: "user", content: "schedule service" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "findCustomer", arguments: '{"email":"a@b.c"}' },
        },
      ],
    },
    { role: "tool", tool_call_id: "call_1", content: '{"ok":true,"data":{}}' },
  ];
}

describe("provider request contract (Bedrock / LiteLLM)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects tool history in messages", () => {
    expect(conversationHasToolMessages(intakeToolHistory())).toBe(true);
    expect(conversationHasToolMessages([{ role: "user", content: "hi" }])).toBe(false);
  });

  it("reproduces incompatible request: tool history without tools parameter", () => {
    expect(() =>
      assertBedrockCompatibleProviderRequest(intakeToolHistory(), undefined),
    ).toThrow(ProviderError);
    expect(() =>
      serializeProviderCompletionBody({
        model: "claude-haiku",
        messages: intakeToolHistory(),
        tools: undefined,
        maxOutputTokens: 100,
      }),
    ).toThrow(/tools parameter/i);
  });

  it("allows structured turn after tools when tool definitions are preserved", () => {
    const tools = toolsForAgent("intake");
    const body = serializeProviderCompletionBody({
      model: "claude-haiku",
      messages: intakeToolHistory(),
      tools,
      maxOutputTokens: 640,
    });
    expect(body.tools?.length).toBeGreaterThan(0);
    const toolNames = (body.tools ?? []).map((t) =>
      t.type === "function" ? t.function.name : "",
    );
    expect(toolNames).toContain("findCustomer");
    expect("tool_choice" in body).toBe(false);
  });

  it("omits tools key for plain text requests", () => {
    const body = serializeProviderCompletionBody({
      model: "claude-sonnet-5-5",
      messages: [{ role: "user", content: "plan" }],
      tools: undefined,
      maxOutputTokens: 512,
    });
    expect(body.tools).toBeUndefined();
  });

  it("passes tools for planner-style requests with tool definitions even if unused", () => {
    const body = serializeProviderCompletionBody({
      model: "claude-sonnet-5-5",
      messages: [{ role: "user", content: "plan" }],
      tools: toolsForAgent("intake"),
      maxOutputTokens: 512,
    });
    expect(body.tools?.length).toBeGreaterThan(0);
  });

  it("serializes live provider payload without tool_choice", async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [{ message: { role: "assistant", content: "{}" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
    vi.spyOn(clientModule, "createLlmClient").mockReturnValue({
      chat: { completions: { create } },
    } as never);

    await completeWithLiveProvider({
      model: "claude-haiku",
      messages: intakeToolHistory(),
      tools: toolsForAgent("intake"),
      maxOutputTokens: 640,
    });

    expect(create).toHaveBeenCalledTimes(1);
    const payload = create.mock.calls[0]![0] as Record<string, unknown>;
    expect(Array.isArray(payload.tools)).toBe(true);
    expect(payload.tool_choice).toBeUndefined();
    const names = ((payload.tools as { type: string; function?: { name: string } }[]) ?? []).map((t) =>
      t.type === "function" ? t.function?.name : "",
    );
    expect(names).toContain("findCustomer");
  });

  it("rejects live provider create when tool history lacks tools", async () => {
    const create = vi.fn();
    vi.spyOn(clientModule, "createLlmClient").mockReturnValue({
      chat: { completions: { create } },
    } as never);

    await expect(
      completeWithLiveProvider({
        model: "claude-haiku",
        messages: intakeToolHistory(),
        tools: undefined,
        maxOutputTokens: 640,
      }),
    ).rejects.toThrow(ProviderError);
    expect(create).not.toHaveBeenCalled();
  });

  it("supports Sonnet and Haiku model ids in serialized body", () => {
    for (const model of ["claude-haiku", "claude-sonnet-5-5"] as const) {
      const body = serializeProviderCompletionBody({
        model,
        messages: intakeToolHistory(),
        tools: toolsForAgent("triage"),
        maxOutputTokens: 400,
      });
      expect(body.model).toBe(model);
      const names = (body.tools ?? []).map((t) => (t.type === "function" ? t.function.name : ""));
      expect(names).toContain("listServiceCatalog");
    }
  });
});