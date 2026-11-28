import { describe, expect, it, vi, beforeAll } from "vitest";
import { authorizeProviderRequest } from "@/lib/llm/provider-authorization";
import type { DatabaseClient } from "@/lib/db/client";

beforeAll(() => {
  process.env.LLM_PRICE_HAIKU_INPUT_MICRO_USD_PER_M = "250000";
  process.env.LLM_PRICE_HAIKU_OUTPUT_MICRO_USD_PER_M = "1250000";
});

function mockClient(rpcPayload: unknown, rpcError: Error | null = null): DatabaseClient {
  return {
    rpc: vi.fn().mockResolvedValue({ data: rpcPayload, error: rpcError }),
  } as unknown as DatabaseClient;
}

describe("authorizeProviderRequest result codes", () => {
  it("accepts only AUTHORIZED for dispatch", async () => {
    const client = mockClient({
      ok: true,
      code: "AUTHORIZED",
      requestId: "11111111-1111-1111-1111-111111111111",
      reservedMicroUsd: 500,
    });

    const handle = await authorizeProviderRequest({
      client,
      demoSessionId: "22222222-2222-2222-2222-222222222222",
      agentRole: "probe",
      modelId: "claude-haiku",
      maxOutputTokens: 256,
      messages: [{ content: "hi" }],
    });

    expect(handle.reservedMicroUsd).toBe(BigInt(500));
  });

  it("rejects AUTHORIZATION_IN_FLIGHT (no second dispatch)", async () => {
    const client = mockClient({
      ok: false,
      code: "AUTHORIZATION_IN_FLIGHT",
      message: "Reservation already exists",
      requestId: "11111111-1111-1111-1111-111111111111",
    });

    await expect(
      authorizeProviderRequest({
        client,
        demoSessionId: "22222222-2222-2222-2222-222222222222",
        agentRole: "probe",
        modelId: "claude-haiku",
        maxOutputTokens: 256,
        messages: [{ content: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });

  it("rejects AUTHORIZATION_CONSUMED", async () => {
    const client = mockClient({
      ok: false,
      code: "AUTHORIZATION_CONSUMED",
      message: "consumed",
    });

    await expect(
      authorizeProviderRequest({
        client,
        demoSessionId: "22222222-2222-2222-2222-222222222222",
        agentRole: "probe",
        modelId: "claude-haiku",
        maxOutputTokens: 256,
        messages: [{ content: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });
});