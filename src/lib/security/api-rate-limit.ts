import type { DatabaseClient } from "@/lib/db/client";
import { SecurityControlError, assertSecurityControlAvailable } from "@/lib/security/security-rpc";

export const API_RATE_LIMITS = {
  sessionInitPerSource10m: 5,
  sessionResetPerSession10m: 2,
  bookingPreparePerSession10m: 5,
  recoveryAnalyzePerSession10m: 3,
  workflowContinuePerSession10m: 5,
  readPerSession1m: 120,
  windowSeconds: 600,
} as const;

type RateResult = { ok: boolean; code?: string; retryAfterSeconds?: number };

export async function assertApiRateLimit(
  client: DatabaseClient,
  bucketKey: string,
  limit: number,
  windowSeconds: number = API_RATE_LIMITS.windowSeconds,
): Promise<void> {
  const { data, error } = await client.rpc("check_api_rate_limit", {
    p_bucket: bucketKey,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });

  if (error) {
    assertSecurityControlAvailable("check_api_rate_limit", error);
    throw new Error(`RATE_LIMIT_CHECK_FAILED: ${error.message}`);
  }

  const payload = (typeof data === "string" ? JSON.parse(data) : data) as RateResult;
  if (!payload.ok) {
    throw new SecurityControlError(
      payload.code ?? "RATE_LIMITED",
      "Too many requests. Try again shortly.",
      payload.retryAfterSeconds,
    );
  }
}