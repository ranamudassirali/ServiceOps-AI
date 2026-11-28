import type { DatabaseClient } from "@/lib/db/client";
import { resolveLlmExecutionMode } from "@/lib/llm/provider";

/**
 * Legacy hook — live provider rate limiting is enforced atomically in
 * `authorize_llm_provider_request` during `completeLlm` (Phase 7).
 */
export async function assertGlobalProviderRateLimit(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<void> {
  void client;
  void demoSessionId;
  if (resolveLlmExecutionMode() === "live") {
    return;
  }
}