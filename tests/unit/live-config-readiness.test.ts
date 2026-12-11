import { afterEach, describe, expect, it, vi } from "vitest";
import { assessLiveConfigurationReadiness } from "@/lib/llm/live-config-readiness";

describe("assessLiveConfigurationReadiness", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports ready when mock mode", () => {
    vi.stubEnv("LLM_EXECUTION_MODE", "mock");
    vi.stubEnv("LLM_LIVE_ENABLED", "false");
    const r = assessLiveConfigurationReadiness();
    expect(r.liveModeRequested).toBe(false);
    expect(r.liveConfigReady).toBe(true);
  });

  it("reports not ready when live without pricing env", () => {
    vi.stubEnv("LLM_EXECUTION_MODE", "live");
    vi.stubEnv("LLM_LIVE_ENABLED", "true");
    vi.stubEnv("LITELLM_API_KEY", "test-key-placeholder");
    vi.stubEnv("LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M", "");
    const r = assessLiveConfigurationReadiness();
    expect(r.liveModeRequested).toBe(true);
    expect(r.liveConfigReady).toBe(false);
    expect(r.missingPricingConfigured).toBe(true);
  });
});