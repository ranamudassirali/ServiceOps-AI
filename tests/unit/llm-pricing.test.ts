import { describe, expect, it, vi, afterEach } from "vitest";
import { estimateReservedMicroUsd, resolveModelPricing } from "@/lib/llm/pricing";

describe("llm pricing", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when model pricing is not configured", () => {
    expect(resolveModelPricing("claude-sonnet-5-5")).toBeNull();
    expect(() =>
      estimateReservedMicroUsd({
        modelId: "claude-sonnet-5-5",
        promptTokenEstimate: 1000,
        maxOutputTokens: 512,
      }),
    ).toThrow(/PRICING_NOT_CONFIGURED/i);
  });

  it("uses configured microdollar pricing for conservative reservation", () => {
    vi.stubEnv("LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M", "3000000");
    vi.stubEnv("LLM_PRICE_SONNET_OUTPUT_MICRO_USD_PER_M", "15000000");
    const reserved = estimateReservedMicroUsd({
      modelId: "claude-sonnet-5-5",
      promptTokenEstimate: 2000,
      maxOutputTokens: 512,
    });
    expect(reserved > BigInt(0)).toBe(true);
  });
});