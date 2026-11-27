import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { completeWithLiveProvider } from "@/lib/llm/live-provider";
import * as clientModule from "@/lib/llm/client";

describe("completeWithLiveProvider", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes max_tokens from maxOutputTokens to LiteLLM", async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [{ message: { role: "assistant", content: "{}" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });

    vi.spyOn(clientModule, "createLlmClient").mockReturnValue({
      chat: { completions: { create } },
    } as never);

    await completeWithLiveProvider({
      model: "claude-sonnet-5-5",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 512,
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        max_tokens: 512,
      }),
    );
  });
});