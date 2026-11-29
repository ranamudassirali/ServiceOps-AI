import { describe, expect, it } from "vitest";

import { mapThrownError } from "@/lib/http/api-error";
import { SecurityControlError } from "@/lib/security/security-rpc";

describe("mapThrownError rate limiting", () => {
  it("maps SecurityControlError RATE_LIMITED to HTTP 429 with Retry-After", async () => {
    const response = mapThrownError(
      new SecurityControlError("RATE_LIMITED", "Too many requests. Try again shortly.", 600),
    );
    expect(response.status).toBe(429);
    const json = (await response.json()) as { error: string; retryAfterSeconds?: number };
    expect(json.error).toBe("RATE_LIMITED");
    expect(json.retryAfterSeconds).toBe(600);
    expect(response.headers.get("Retry-After")).toBe("600");
  });
});