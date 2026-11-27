import { getServerEnv } from "@/lib/env";
import type { ProviderCompletionRequest, ProviderCompletionResult } from "@/lib/llm/types";
import { ProviderError } from "@/lib/llm/types";
import { completeWithLiveProvider } from "@/lib/llm/live-provider";
import { completeWithMockProvider } from "@/lib/llm/mock-provider";

export type LlmProviderContext = {
  agentRole: string;
  scenarioHint?: string;
};

export function resolveLlmExecutionMode(): "mock" | "live" {
  const env = getServerEnv();
  if (!env.LLM_LIVE_ENABLED) {
    return "mock";
  }
  if (env.LLM_EXECUTION_MODE === "live" && env.LITELLM_API_KEY) {
    return "live";
  }
  return "mock";
}

export async function completeLlm(
  ctx: LlmProviderContext,
  request: ProviderCompletionRequest,
): Promise<ProviderCompletionResult> {
  const mode = resolveLlmExecutionMode();

  if (mode === "live") {
    try {
      return await completeWithLiveProvider(request);
    } catch (err) {
      if (err instanceof ProviderError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : "Unknown provider error";
      throw new ProviderError("PROVIDER_ERROR", message, isRetryableProviderMessage(message));
    }
  }

  return completeWithMockProvider(ctx, request);
}

function isRetryableProviderMessage(message: string): boolean {
  return /timeout|503|502|504|rate/i.test(message);
}