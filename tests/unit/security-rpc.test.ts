import { afterEach, describe, expect, it, vi } from "vitest";
import { assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { assertSecurityControlAvailable } from "@/lib/security/security-rpc";

describe("security rpc fail-closed", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("blocks rate limit checks in production when RPC is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const client = {
      rpc: vi.fn().mockResolvedValue({
        error: { message: "Could not find the function check_api_rate_limit", code: "PGRST202" },
      }),
    };

    await expect(
      assertApiRateLimit(client as never, "demo_init:test", 5),
    ).rejects.toMatchObject({ code: "SECURITY_RPC_UNAVAILABLE" });
  });

  it("allows local mock skip when migrations are missing and strict mode is off", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SECURITY_STRICT", "false");
    vi.stubEnv("ALLOW_LOCAL_SECURITY_BYPASS", "true");
    vi.stubEnv("LLM_LIVE_ENABLED", "false");
    vi.stubEnv("LLM_EXECUTION_MODE", "mock");
    vi.stubEnv("AGENT_MODE", "demo");
    expect(() =>
      assertSecurityControlAvailable("check_api_rate_limit", {
        message: "Could not find the function",
        code: "PGRST202",
      }),
    ).not.toThrow();
  });

  it("fails closed in production when RPC is missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_LOCAL_SECURITY_BYPASS", "true");
    expect(() =>
      assertSecurityControlAvailable("check_api_rate_limit", {
        message: "Could not find the function",
        code: "PGRST202",
      }),
    ).toThrow(/SECURITY_RPC_UNAVAILABLE|Required security RPC/);
  });

  it("fails closed in SECURITY_STRICT when RPC is missing", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SECURITY_STRICT", "true");
    vi.stubEnv("ALLOW_LOCAL_SECURITY_BYPASS", "true");
    expect(() =>
      assertSecurityControlAvailable(
        "authorize_llm_provider_request",
        { message: "Could not find the function", code: "PGRST202" },
        { liveContext: true },
      ),
    ).toThrow(/Required security RPC|SECURITY_RPC_UNAVAILABLE/);
  });

  it("fails closed in live execution mode when RPC is missing", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SECURITY_STRICT", "false");
    vi.stubEnv("LLM_EXECUTION_MODE", "live");
    vi.stubEnv("LLM_LIVE_ENABLED", "true");
    expect(() =>
      assertSecurityControlAvailable("check_api_rate_limit", {
        message: "Could not find the function",
        code: "PGRST202",
      }),
    ).toThrow(/SECURITY_RPC_UNAVAILABLE|Required security RPC/);
  });
});