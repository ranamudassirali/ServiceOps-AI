import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import { ProviderError } from "@/lib/llm/types";

export type SerializedProviderCompletionBody = {
  model: string;
  messages: ChatCompletionMessageParam[];
  max_tokens: number;
  temperature?: number;
  tools?: ChatCompletionTool[];
};

/** True when the conversation includes assistant tool_calls or tool role messages (Bedrock requires `tools` in that case). */
export function conversationHasToolMessages(messages: ChatCompletionMessageParam[]): boolean {
  return messages.some((message) => {
    if (message.role === "tool") return true;
    if (message.role === "assistant" && "tool_calls" in message) {
      const toolCalls = (message as { tool_calls?: unknown[] }).tool_calls;
      return Array.isArray(toolCalls) && toolCalls.length > 0;
    }
    return false;
  });
}

export function resolveProviderTools(
  messages: ChatCompletionMessageParam[],
  tools: ChatCompletionTool[] | undefined,
): ChatCompletionTool[] | undefined {
  if (!conversationHasToolMessages(messages)) {
    return tools?.length ? tools : undefined;
  }
  if (!tools?.length) {
    return undefined;
  }
  return tools;
}

/**
 * Bedrock (via LiteLLM) rejects requests that omit `tools` when prior turns used tool calling.
 * Callers must pass tool definitions whenever tool history is present.
 */
export function assertBedrockCompatibleProviderRequest(
  messages: ChatCompletionMessageParam[],
  tools: ChatCompletionTool[] | undefined,
): ChatCompletionTool[] | undefined {
  const resolved = resolveProviderTools(messages, tools);
  if (conversationHasToolMessages(messages) && !resolved?.length) {
    throw new ProviderError(
      "PROVIDER_ERROR",
      "Provider request incompatible: tool conversation history requires a non-empty tools parameter.",
      false,
    );
  }
  return resolved;
}

export function serializeProviderCompletionBody(params: {
  model: string;
  messages: ChatCompletionMessageParam[];
  tools: ChatCompletionTool[] | undefined;
  maxOutputTokens: number;
  temperature?: number;
}): SerializedProviderCompletionBody {
  const tools = assertBedrockCompatibleProviderRequest(params.messages, params.tools);
  const body: SerializedProviderCompletionBody = {
    model: params.model,
    messages: params.messages,
    max_tokens: params.maxOutputTokens,
    temperature: params.temperature,
  };
  if (tools?.length) {
    body.tools = tools;
  }
  return body;
}