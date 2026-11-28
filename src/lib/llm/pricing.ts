import { getServerEnv } from "@/lib/env";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";

export type ModelPricingMicroUsdPerM = {
  inputMicroUsdPerM: bigint;
  outputMicroUsdPerM: bigint;
};

function parseMicroUsdPerM(name: string): bigint | null {
  const raw = process.env[name];
  if (raw == null || raw.trim() === "") {
    return null;
  }
  const parsed = BigInt(raw);
  if (parsed < BigInt(0)) {
    throw new Error(`Invalid ${name}`);
  }
  return parsed;
}

export function resolveModelPricing(modelId: string): ModelPricingMicroUsdPerM | null {
  const env = getServerEnv();
  if (modelId === env.LITELLM_REASONING_MODEL) {
    const inputMicroUsdPerM = parseMicroUsdPerM("LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M");
    const outputMicroUsdPerM = parseMicroUsdPerM("LLM_PRICE_SONNET_OUTPUT_MICRO_USD_PER_M");
    if (inputMicroUsdPerM == null || outputMicroUsdPerM == null) {
      return null;
    }
    return { inputMicroUsdPerM, outputMicroUsdPerM };
  }
  if (modelId === env.LITELLM_FAST_MODEL) {
    const inputMicroUsdPerM = parseMicroUsdPerM("LLM_PRICE_HAIKU_INPUT_MICRO_USD_PER_M");
    const outputMicroUsdPerM = parseMicroUsdPerM("LLM_PRICE_HAIKU_OUTPUT_MICRO_USD_PER_M");
    if (inputMicroUsdPerM == null || outputMicroUsdPerM == null) {
      return null;
    }
    return { inputMicroUsdPerM, outputMicroUsdPerM };
  }
  return null;
}

export function estimateReservedMicroUsd(params: {
  modelId: string;
  promptTokenEstimate: number;
  maxOutputTokens: number;
}): bigint {
  const pricing = resolveModelPricing(params.modelId);
  if (!pricing) {
    throw new Error("LLM_PRICING_NOT_CONFIGURED");
  }
  const prompt = BigInt(Math.max(0, params.promptTokenEstimate));
  const output = BigInt(Math.max(1, params.maxOutputTokens));
  const million = BigInt(1_000_000);
  const inputCost = (prompt * pricing.inputMicroUsdPerM) / million;
  const outputCost = (output * pricing.outputMicroUsdPerM) / million;
  const subtotal = inputCost + outputCost;
  return subtotal + subtotal / BigInt(5) + BigInt(10);
}

export function estimatePromptTokensFromMessages(messages: { content?: unknown }[]): number {
  let chars = 0;
  for (const message of messages) {
    if (typeof message.content === "string") {
      chars += message.content.length;
    }
  }
  return Math.min(Math.ceil(chars / 4) + 256, WORKFLOW_LLM_LIMITS.maxCustomerRequestChars * 2);
}

export function usageToMicroUsd(modelId: string, usage: { promptTokens: number; completionTokens: number }): bigint | null {
  const pricing = resolveModelPricing(modelId);
  if (!pricing) {
    return null;
  }
  const prompt = BigInt(Math.max(0, usage.promptTokens));
  const completion = BigInt(Math.max(0, usage.completionTokens));
  const million = BigInt(1_000_000);
  return (prompt * pricing.inputMicroUsdPerM) / million + (completion * pricing.outputMicroUsdPerM) / million;
}