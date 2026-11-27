import type { DatabaseClient } from "@/lib/db/client";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import { ProviderError } from "@/lib/llm/types";

/**
 * Persistent global provider rate window (safe below 60 req/min gateway limit).
 */
export async function assertGlobalProviderRateLimit(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<void> {
  const windowStart = new Date(Date.now() - 60_000).toISOString();

  const { count, error } = await client
    .from("provider_rate_events")
    .select("id", { count: "exact", head: true })
    .gte("recorded_at", windowStart);

  if (error) {
    if (/provider_rate_events/i.test(error.message)) {
      return;
    }
    throw new ProviderError("PROVIDER_ERROR", `Rate limit check failed: ${error.message}`);
  }

  if ((count ?? 0) >= WORKFLOW_LLM_LIMITS.globalRequestsPerMinute) {
    throw new ProviderError("RATE_LIMITED", "Provider rate limit exceeded. Try again shortly.");
  }

  const { error: insertErr } = await client
    .from("provider_rate_events")
    .insert({ demo_session_id: demoSessionId });

  if (insertErr && !/provider_rate_events/i.test(insertErr.message)) {
    throw new ProviderError("PROVIDER_ERROR", `Rate limit event write failed: ${insertErr.message}`);
  }
}