import { getServerEnv } from "@/lib/env";
import type { DatabaseClient } from "@/lib/db/client";
import type { ProviderCompletionRequest, ProviderCompletionResult } from "@/lib/llm/types";
import { ProviderError } from "@/lib/llm/types";
import { completeWithLiveProvider } from "@/lib/llm/live-provider";
import { assertLiteLlmBaseUrlConfigured } from "@/lib/llm/model-allowlist";
import { completeWithMockProvider } from "@/lib/llm/mock-provider";
import {
  authorizeProviderRequest,
  markProviderRequestUncertain,
  settleProviderRequest,
  type ProviderAuthorizationHandle,
} from "@/lib/llm/provider-authorization";

export type LlmProviderContext = {
  agentRole: string;
  scenarioHint?: string;
  runtime?: {
    client: DatabaseClient;
    demoSessionId: string;
    workflowRunId?: string;
    idempotencyScope?: string;
  };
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

export function assertLiveConfigurationAllowed(): void {
  const env = getServerEnv();
  if (env.LLM_EXECUTION_MODE !== "live" || !env.LLM_LIVE_ENABLED) {
    return;
  }
  if (!env.LITELLM_API_KEY) {
    throw new ProviderError("LIVE_DISABLED", "Live mode requires LITELLM_API_KEY.");
  }
  const pricingKeys = [
    "LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M",
    "LLM_PRICE_SONNET_OUTPUT_MICRO_USD_PER_M",
    "LLM_PRICE_HAIKU_INPUT_MICRO_USD_PER_M",
    "LLM_PRICE_HAIKU_OUTPUT_MICRO_USD_PER_M",
  ];
  for (const key of pricingKeys) {
    if (!process.env[key]) {
      throw new ProviderError(
        "LIVE_DISABLED",
        `Live mode requires verified pricing env var ${key}.`,
      );
    }
  }
}

export async function completeLlm(
  ctx: LlmProviderContext,
  request: ProviderCompletionRequest,
): Promise<ProviderCompletionResult> {
  const mode = resolveLlmExecutionMode();

  if (mode === "live") {
    assertLiveConfigurationAllowed();
    assertLiteLlmBaseUrlConfigured();
    if (!ctx.runtime?.client) {
      throw new ProviderError(
        "LIVE_DISABLED",
        "Live LLM requires server database context for global authorization.",
      );
    }

    let handle: ProviderAuthorizationHandle | null = null;
    try {
      handle = await authorizeProviderRequest({
        client: ctx.runtime.client,
        demoSessionId: ctx.runtime.demoSessionId,
        workflowRunId: ctx.runtime.workflowRunId,
        agentRole: ctx.agentRole,
        modelId: request.model,
        maxOutputTokens: request.maxOutputTokens,
        messages: request.messages,
        idempotencyScope: ctx.runtime.idempotencyScope,
      });

      const completion = await completeWithLiveProvider(request);
      await settleProviderRequest(ctx.runtime.client, handle, {
        modelId: request.model,
        usage: completion.usage,
      });
      return completion;
    } catch (err) {
      if (handle) {
        await markProviderRequestUncertain(ctx.runtime.client, handle).catch(() => undefined);
      }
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