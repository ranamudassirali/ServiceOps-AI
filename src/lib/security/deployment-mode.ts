import { getServerEnv } from "@/lib/env";

/**
 * When true, missing durable security RPCs must block protected operations (no silent bypass).
 */
export function requiresDurableSecurityControls(): boolean {
  if (process.env.SECURITY_STRICT === "true") {
    return true;
  }
  if (process.env.NODE_ENV === "production") {
    return true;
  }
  const env = getServerEnv();
  if (env.LLM_LIVE_ENABLED || env.LLM_EXECUTION_MODE === "live") {
    return true;
  }
  if (env.AGENT_MODE === "production") {
    return true;
  }
  return false;
}

/**
 * Explicit local-only escape hatch for mock development without Phase 7 SQL applied.
 * Never available in production or when live LLM is enabled.
 */
export function allowsLocalSecurityBypass(): boolean {
  if (requiresDurableSecurityControls()) {
    return false;
  }
  return process.env.ALLOW_LOCAL_SECURITY_BYPASS === "true";
}