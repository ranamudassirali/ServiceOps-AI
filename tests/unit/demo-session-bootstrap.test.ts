import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ensureDemoSessionInitialized,
  invalidateDemoSessionBootstrapCache,
} from "@/lib/customer/demo-session-bootstrap";

describe("ensureDemoSessionInitialized", () => {
  afterEach(() => {
    invalidateDemoSessionBootstrapCache();
    vi.unstubAllGlobals();
  });

  it("reuses active session from GET without POST", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.url;
    const method = init?.method ?? (typeof input !== "string" ? input.method : "GET");
    if (url.endsWith("/api/demo/session") && method === "GET") {
      return new Response(JSON.stringify({ active: true, demoSessionId: "sess-1" }), { status: 200 });
    }
    throw new Error(`Unexpected fetch ${method} ${url}`);
  });
    vi.stubGlobal("fetch", fetchMock);

    const result = await ensureDemoSessionInitialized();
    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method ?? "GET").toBe("GET");
  });

  it("respects 429 retryAfterSeconds from POST", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const method = init?.method ?? (typeof input !== "string" ? input.method : "GET");
      if (url.endsWith("/api/demo/session") && method === "GET") {
        return new Response(JSON.stringify({ active: false }), { status: 200 });
      }
      if (url.endsWith("/api/demo/session") && method === "POST") {
        return new Response(
          JSON.stringify({
            error: "RATE_LIMITED",
            message: "Too many requests.",
            retryAfterSeconds: 120,
          }),
          { status: 429, headers: { "Retry-After": "120" } },
        );
      }
      throw new Error(`Unexpected fetch ${method} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await ensureDemoSessionInitialized();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("RATE_LIMITED");
      expect(result.retryAfterSeconds).toBe(120);
    }
  });
});