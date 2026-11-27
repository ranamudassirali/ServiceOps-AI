import { describe, expect, it } from "vitest";
import { parseStructuredJson, parseToolCallArguments, extractJsonCandidate } from "@/lib/llm/structured-parse";
import { parseAgentJson } from "@/lib/llm/tool-loop";

describe("extractJsonCandidate", () => {
  it("strips markdown fences", () => {
    const raw = 'Here is the plan:\n```json\n{"workflow":"booking_preparation"}\n```';
    expect(extractJsonCandidate(raw)).toBe('{"workflow":"booking_preparation"}');
  });
});

describe("parseStructuredJson", () => {
  it("parses valid JSON", () => {
    const r = parseStructuredJson('{"a":1,"b":[1,2]}');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toEqual({ a: 1, b: [1, 2] });
  });

  it("classifies malformed JSON", () => {
    const r = parseStructuredJson('{"items":[1,2,');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.category).toBe("TRUNCATED_JSON");
    }
  });

  it("detects truncated array syntax", () => {
    const broken = `{"requiredAgents":["intake","triage",`;
    const r = parseStructuredJson(broken);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.likelyTruncated).toBe(true);
      expect(["TRUNCATED_JSON", "MALFORMED_JSON"]).toContain(r.category);
    }
  });

  it("parses JSON embedded in prose", () => {
    const r = parseStructuredJson('Sure! {"workflow":"booking_preparation","objective":"x","requiredAgents":["intake"]}');
    expect(r.ok).toBe(true);
  });

  it("rejects empty output", () => {
    const r = parseStructuredJson("   ");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.category).toBe("EMPTY_OUTPUT");
  });
});

describe("parseToolCallArguments", () => {
  it("parses valid tool args", () => {
    const r = parseToolCallArguments('{"email":"a@b.example"}');
    expect(r.ok).toBe(true);
  });

  it("rejects invalid tool args without executing", () => {
    const r = parseToolCallArguments("{not json");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.category).toBe("TOOL_ARGS_INVALID");
  });
});

describe("parseAgentJson", () => {
  it("wraps failures with AGENT_OUTPUT_NOT_JSON", () => {
    expect(() => parseAgentJson("{bad")).toThrow(/AGENT_OUTPUT_NOT_JSON/);
  });
});