import OpenAI from "openai";
import { createLlmClient } from "@/lib/llm/client";
import { assertAllowedProviderModel } from "@/lib/llm/model-allowlist";
import type { ProviderCompletionRequest, ProviderCompletionResult } from "@/lib/llm/types";
import { ProviderError } from "@/lib/llm/types";

export async function completeWithLiveProvider(
  request: ProviderCompletionRequest,
): Promise<ProviderCompletionResult> {
  assertAllowedProviderModel(request.model);
  let client: OpenAI;
  try {
    client = createLlmClient();
  } catch {
    throw new ProviderError(
      "LIVE_DISABLED",
      "Live LLM requested but LITELLM_API_KEY is not configured.",
    );
  }

  const response = await client.chat.completions.create({
    model: request.model,
    messages: request.messages,
    tools: request.tools,
    max_tokens: request.maxOutputTokens,
    temperature: request.temperature ?? 0.2,
  });

  const choice = response.choices[0];
  if (!choice?.message) {
    throw new ProviderError("PROVIDER_ERROR", "Provider returned an empty completion.");
  }

  const usage = response.usage
    ? {
        promptTokens: response.usage.prompt_tokens ?? 0,
        completionTokens: response.usage.completion_tokens ?? 0,
        totalTokens: response.usage.total_tokens ?? 0,
      }
    : undefined;

  return {
    executionMode: "live",
    model: request.model,
    message: {
      role: "assistant",
      content: choice.message.content,
      tool_calls: choice.message.tool_calls
        ?.filter((tc): tc is OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall => tc.type === "function")
        .map((tc) => ({
          id: tc.id,
          type: "function" as const,
          function: {
            name: tc.function.name,
            arguments: tc.function.arguments,
          },
        })),
    },
    usage,
    finishReason: choice.finish_reason ?? "stop",
  };
}