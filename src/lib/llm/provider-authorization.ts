import { randomUUID } from "crypto";
import type { DatabaseClient } from "@/lib/db/client";
import {
  estimatePromptTokensFromMessages,
  estimateReservedMicroUsd,
  usageToMicroUsd,
} from "@/lib/llm/pricing";
import { assertAllowedProviderModel } from "@/lib/llm/model-allowlist";
import { ProviderError, WORKFLOW_LLM_LIMITS, type LlmUsageRecord } from "@/lib/llm/types";
import { assertSecurityControlAvailable } from "@/lib/security/security-rpc";

export type ProviderAuthorizationContext = {
  client: DatabaseClient;
  demoSessionId: string;
  workflowRunId?: string;
  agentRole: string;
  modelId: string;
  maxOutputTokens: number;
  messages: { content?: unknown }[];
  idempotencyScope?: string;
};

export type ProviderAuthorizationHandle = {
  requestId: string;
  reservedMicroUsd: bigint;
};

type RpcAuthorizeResult = {
  ok: boolean;
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
};

export async function authorizeProviderRequest(
  ctx: ProviderAuthorizationContext,
): Promise<ProviderAuthorizationHandle> {
  assertAllowedProviderModel(ctx.modelId);
  const requestId = randomUUID();
  const promptTokenEstimate = estimatePromptTokensFromMessages(ctx.messages);
  let reservedMicroUsd: bigint;
  try {
    reservedMicroUsd = estimateReservedMicroUsd({
      modelId: ctx.modelId,
      promptTokenEstimate,
      maxOutputTokens: ctx.maxOutputTokens,
    });
  } catch {
    throw new ProviderError(
      "LIVE_DISABLED",
      "Live LLM pricing is not configured. Set verified LLM_PRICE_* env vars and configure the global budget.",
    );
  }

  const { data, error } = await ctx.client.rpc("authorize_llm_provider_request", {
    p_request_id: requestId,
    p_model_id: ctx.modelId,
    p_reserved_micro_usd: Number(reservedMicroUsd),
    p_demo_session_id: ctx.demoSessionId,
    p_workflow_run_id: ctx.workflowRunId ?? null,
    p_agent_role: ctx.agentRole,
    p_idempotency_scope: ctx.idempotencyScope ?? null,
    p_global_rpm_limit: WORKFLOW_LLM_LIMITS.globalRequestsPerMinute,
    p_max_concurrent: WORKFLOW_LLM_LIMITS.maxConcurrentProviderRequests,
    p_lease_seconds: WORKFLOW_LLM_LIMITS.providerLeaseSeconds,
    p_budget_key: "global",
  });

  if (error) {
    assertSecurityControlAvailable("authorize_llm_provider_request", error, { liveContext: true });
    throw new ProviderError("PROVIDER_ERROR", `Authorization failed: ${error.message}`);
  }

  const payload = (typeof data === "string" ? JSON.parse(data) : data) as RpcAuthorizeResult & {
    requestId?: string;
    reservedMicroUsd?: number;
  };
  if (!payload.ok) {
    const code = payload.code ?? "PROVIDER_ERROR";
    if (code === "RATE_LIMITED" || code === "PROVIDER_BUSY") {
      throw new ProviderError("RATE_LIMITED", payload.message ?? "Provider rate limit exceeded", true);
    }
    if (code === "BUDGET_EXCEEDED") {
      throw new ProviderError("BUDGET_EXCEEDED", payload.message ?? "Global LLM budget exhausted");
    }
    if (code === "LIVE_DISABLED") {
      throw new ProviderError("LIVE_DISABLED", payload.message ?? "Live LLM disabled");
    }
    if (
      code === "AUTHORIZATION_CONSUMED" ||
      code === "AUTHORIZATION_IN_FLIGHT" ||
      code === "AUTHORIZATION_PARAMETER_MISMATCH" ||
      code === "IDEMPOTENCY_CONFLICT"
    ) {
      throw new ProviderError("PROVIDER_ERROR", payload.message ?? "Authorization already consumed or conflicted");
    }
    throw new ProviderError("PROVIDER_ERROR", payload.message ?? "Provider authorization rejected");
  }

  if (payload.code !== "AUTHORIZED") {
    throw new ProviderError(
      "PROVIDER_ERROR",
      `Unexpected authorization code: ${payload.code ?? "missing"}; provider dispatch blocked`,
    );
  }

  const resolvedRequestId = payload.requestId ? String(payload.requestId) : requestId;

  const reserved =
    payload.reservedMicroUsd != null
      ? BigInt(Math.trunc(payload.reservedMicroUsd))
      : reservedMicroUsd;

  return { requestId: resolvedRequestId, reservedMicroUsd: reserved };
}

export async function settleProviderRequest(
  client: DatabaseClient,
  handle: ProviderAuthorizationHandle,
  params: {
    modelId: string;
    usage?: LlmUsageRecord;
    providerReportedCostUsd?: number;
  },
): Promise<void> {
  const hasProviderCost = params.providerReportedCostUsd != null && !params.usage?.estimated;
  const hasCalculatedUsage = params.usage != null && !params.usage.estimated;
  const isEstimated = params.usage?.estimated === true;

  const usageMicro = hasProviderCost
    ? BigInt(Math.ceil((params.providerReportedCostUsd ?? 0) * 1_000_000))
    : hasCalculatedUsage
      ? usageToMicroUsd(params.modelId, params.usage!)
      : isEstimated && params.usage
        ? usageToMicroUsd(params.modelId, params.usage)
        : null;

  const actualMicro = usageMicro ?? Number(handle.reservedMicroUsd);

  const { data, error } = await client.rpc("settle_llm_provider_request", {
    p_request_id: handle.requestId,
    p_actual_micro_usd: Number(actualMicro),
    p_prompt_tokens: params.usage?.promptTokens ?? null,
    p_completion_tokens: params.usage?.completionTokens ?? null,
    p_total_tokens: params.usage?.totalTokens ?? null,
    p_provider_reported: hasProviderCost,
    p_calculated_from_verified_pricing: hasCalculatedUsage && !hasProviderCost && !isEstimated,
    p_budget_key: "global",
  });

  if (error) {
    assertSecurityControlAvailable("settle_llm_provider_request", error, { liveContext: true });
    throw new ProviderError("PROVIDER_ERROR", `Settlement failed: ${error.message}`);
  }

  const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean; code?: string; message?: string };
  if (payload && payload.ok === false) {
    throw new ProviderError("PROVIDER_ERROR", payload.message ?? `Settlement rejected: ${payload.code ?? "unknown"}`);
  }
}

export async function markProviderRequestUncertain(
  client: DatabaseClient,
  handle: ProviderAuthorizationHandle,
): Promise<void> {
  const { error } = await client.rpc("mark_llm_provider_request_uncertain", {
    p_request_id: handle.requestId,
    p_budget_key: "global",
  });
  if (error) {
    assertSecurityControlAvailable("mark_llm_provider_request_uncertain", error, { liveContext: true });
    throw new ProviderError("PROVIDER_ERROR", `Uncertain settlement failed: ${error.message}`);
  }
}