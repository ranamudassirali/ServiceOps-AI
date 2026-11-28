import OpenAI from "openai";

import { getServerEnv } from "@/lib/env";

/**
 * Server-only OpenAI-compatible client for the SSI LiteLLM gateway.
 * Do not invoke during Phase 1 scaffolding unless explicitly testing with credentials.
 */
export function createLlmClient() {
  const env = getServerEnv();

  if (!env.LITELLM_API_KEY) {
    throw new Error(
      "LITELLM_API_KEY is not configured. Set it in your local .env file."
    );
  }

  return new OpenAI({
    apiKey: env.LITELLM_API_KEY,
    baseURL: env.LITELLM_BASE_URL,
    maxRetries: 0,
    timeout: 120_000,
  });
}

export function getModelNames() {
  const env = getServerEnv();
  return {
    reasoning: env.LITELLM_REASONING_MODEL,
    fast: env.LITELLM_FAST_MODEL,
  };
}