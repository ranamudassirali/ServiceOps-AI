import { afterEach, describe, expect, it, vi } from "vitest";
import { assertTrustedMutationOrigin } from "@/lib/security/mutation-origin";

describe("mutation origin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows localhost development origin", () => {
    const request = new Request("http://localhost/api/demo/session", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    expect(() => assertTrustedMutationOrigin(request)).not.toThrow();
  });

  it("rejects untrusted cross-origin requests", () => {
    vi.stubEnv("ALLOWED_APP_ORIGINS", "https://serviceops.example");
    const request = new Request("https://serviceops.example/api/demo/session", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(() => assertTrustedMutationOrigin(request)).toThrow(/UNTRUSTED_ORIGIN/);
  });

  it("allows server-to-server requests without Origin header", () => {
    const request = new Request("http://localhost/api/demo/session", { method: "POST" });
    expect(() => assertTrustedMutationOrigin(request)).not.toThrow();
  });
});