import { describe, expect, it } from "vitest";
import { MAX_MUTATION_BODY_BYTES, readMutationJsonBody } from "@/lib/http/mutation-request";

describe("mutation request body limits", () => {
  it("rejects bodies exceeding byte limit", async () => {
    const payload = "x".repeat(MAX_MUTATION_BODY_BYTES + 1);
    const request = new Request("http://localhost", {
      method: "POST",
      body: payload,
      headers: { "content-type": "application/json" },
    });
    await expect(readMutationJsonBody(request)).rejects.toMatchObject({ code: "BODY_TOO_LARGE" });
  });

  it("parses valid JSON bodies", async () => {
    const request = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ ok: true }),
      headers: { "content-type": "application/json" },
    });
    await expect(readMutationJsonBody(request)).resolves.toEqual({ ok: true });
  });
});