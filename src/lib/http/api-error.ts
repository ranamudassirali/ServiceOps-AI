import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ProviderError } from "@/lib/llm/types";
import { SecurityControlError } from "@/lib/security/security-rpc";

export function correlationId(): string {
  return randomUUID();
}

export function apiError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
  responseHeaders?: Record<string, string>,
): NextResponse {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    ...responseHeaders,
  };
  return NextResponse.json(
    {
      error: code,
      message,
      requestId: correlationId(),
      ...extra,
    },
    {
      status,
      headers,
    },
  );
}

export function mapThrownError(err: unknown): NextResponse {
  if (err instanceof ProviderError) {
    const status =
      err.code === "RATE_LIMITED" ? 429 : err.code === "BUDGET_EXCEEDED" ? 402 : err.code === "LIVE_DISABLED" ? 503 : 502;
    return apiError(status, err.code, err.message, { retryable: err.retryable });
  }
  const message = err instanceof Error ? err.message : "Unexpected error";
  if (err instanceof SecurityControlError) {
    const status =
      err.code === "RATE_LIMITED"
        ? 429
        : err.code === "SECURITY_RPC_UNAVAILABLE"
          ? 503
          : err.code === "WORKFLOW_LEASE_BUSY"
            ? 409
            : 500;
    const retryHeaders =
      err.code === "RATE_LIMITED" && err.retryAfterSeconds
        ? { "Retry-After": String(err.retryAfterSeconds) }
        : undefined;
    return apiError(
      status,
      err.code,
      err.message,
      { retryAfterSeconds: err.retryAfterSeconds },
      retryHeaders,
    );
  }
  if (message === "UNTRUSTED_ORIGIN") {
    return apiError(403, "FORBIDDEN", "Cross-origin mutation rejected.");
  }
  if (message === "WORKFLOW_LEASE_BUSY") {
    return apiError(409, "WORKFLOW_BUSY", "Another workflow is active for this session.");
  }
  if (message === "SECURITY_RPC_UNAVAILABLE") {
    return apiError(503, "SECURITY_NOT_READY", "Security controls are not available.");
  }
  if (message === "RATE_LIMITED" || message.startsWith("RATE_LIMIT")) {
    const retryAfterSeconds = (err as Error & { retryAfterSeconds?: number }).retryAfterSeconds;
    return apiError(429, "RATE_LIMITED", "Too many requests. Try again shortly.", { retryAfterSeconds });
  }
  return apiError(500, "INTERNAL_ERROR", "Request failed.");
}