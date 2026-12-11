import { getServerEnv } from "@/lib/env";

const PRICING_ENV_KEYS = [
  "LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M",
  "LLM_PRICE_SONNET_OUTPUT_MICRO_USD_PER_M",
  "LLM_PRICE_HAIKU_INPUT_MICRO_USD_PER_M",
  "LLM_PRICE_HAIKU_OUTPUT_MICRO_USD_PER_M",
] as const;

export type LiveConfigReadiness = {
  /** Live mode flags on and runtime can attempt provider calls. */
  liveModeRequested: boolean;
  /** Pricing + API key present for budget authorization. */
  liveConfigReady: boolean;
  missingPricingConfigured: boolean;
};

export function assessLiveConfigurationReadiness(): LiveConfigReadiness {
  const env = getServerEnv();
  const liveModeRequested = env.LLM_EXECUTION_MODE === "live" && env.LLM_LIVE_ENABLED;
  if (!liveModeRequested) {
    return { liveModeRequested: false, liveConfigReady: true, missingPricingConfigured: false };
  }
  const hasKey = Boolean(env.LITELLM_API_KEY);
  const missingPricing = PRICING_ENV_KEYS.some((key) => !process.env[key]);
  return {
    liveModeRequested: true,
    liveConfigReady: hasKey && !missingPricing,
    missingPricingConfigured: missingPricing || !hasKey,
  };
}

export const LIVE_CONFIG_USER_MESSAGE =
  "Live LLM is enabled but server pricing configuration is incomplete. Add verified LLM_PRICE_* values from the deployment guide, then restart the application.";