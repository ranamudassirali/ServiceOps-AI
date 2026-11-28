import { getServerEnv } from "@/lib/env";
import { ProviderError } from "@/lib/llm/types";

export function listAllowedModelIds(): string[] {
  const env = getServerEnv();
  return [env.LITELLM_REASONING_MODEL, env.LITELLM_FAST_MODEL];
}

export function assertAllowedProviderModel(modelId: string): void {
  const allowed = listAllowedModelIds();
  if (!allowed.includes(modelId)) {
    throw new ProviderError(
      "PROVIDER_ERROR",
      `Model "${modelId}" is not in the configured allowlist.`,
    );
  }
}

export function assertLiteLlmBaseUrlConfigured(): void {
  if (process.env.SECURITY_STRICT !== "true" && process.env.NODE_ENV !== "production") {
    return;
  }
  const env = getServerEnv();
  const expected = "https://apissidevbuddy-qa.ssidecisions.com/litellm/v1";
  if (env.LITELLM_BASE_URL !== expected) {
    throw new ProviderError(
      "LIVE_DISABLED",
      "LiteLLM base URL must match the organizer gateway configuration.",
    );
  }
}