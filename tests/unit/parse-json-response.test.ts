import { describe, expect, it } from "vitest";
import { parseJsonResponse } from "@/lib/http/parse-json-response";

describe("parseJsonResponse", () => {
  it("handles empty body", async () => {
    const res = new Response("", { status: 500, headers: { "content-type": "text/plain" } });
    const parsed = await parseJsonResponse(res);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toBe("Empty response body");
  });

  it("parses JSON success", async () => {
    const res = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    const parsed = await parseJsonResponse<{ ok: boolean }>(res);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.ok).toBe(true);
  });
});