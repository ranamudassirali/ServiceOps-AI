import type { ParseErrorCategory } from "@/lib/llm/parse-diagnostics";

export type StructuredParseResult =
  | { ok: true; value: unknown; candidateLength: number }
  | { ok: false; category: ParseErrorCategory; message: string; candidateLength: number; likelyTruncated: boolean };

export function extractJsonCandidate(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const firstBrace = trimmed.indexOf("{");
  const firstBracket = trimmed.indexOf("[");
  const start =
    firstBrace === -1
      ? firstBracket
      : firstBracket === -1
        ? firstBrace
        : Math.min(firstBrace, firstBracket);

  if (start < 0) {
    return trimmed;
  }

  return trimmed.slice(start);
}

export function parseStructuredJson(text: string): StructuredParseResult {
  const candidate = extractJsonCandidate(text);
  const candidateLength = candidate.length;

  if (!candidate) {
    return {
      ok: false,
      category: "EMPTY_OUTPUT",
      message: "No JSON candidate in model output",
      candidateLength: 0,
      likelyTruncated: false,
    };
  }

  const likelyTruncated = isLikelyTruncatedJson(candidate);

  try {
    const value = JSON.parse(candidate);
    return { ok: true, value, candidateLength };
  } catch (firstErr) {
    const message = firstErr instanceof Error ? firstErr.message : "invalid JSON";

    if (candidate.includes("{") && candidate.includes("}")) {
      const start = candidate.indexOf("{");
      const end = candidate.lastIndexOf("}");
      if (end > start) {
        const slice = candidate.slice(start, end + 1);
        try {
          const value = JSON.parse(slice);
          return { ok: true, value, candidateLength: slice.length };
        } catch {
          // fall through
        }
      }
    }

    return {
      ok: false,
      category: likelyTruncated ? "TRUNCATED_JSON" : "MALFORMED_JSON",
      message,
      candidateLength,
      likelyTruncated,
    };
  }
}

export function parseToolCallArguments(raw: string): StructuredParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      category: "TOOL_ARGS_INVALID",
      message: "Empty tool arguments",
      candidateLength: 0,
      likelyTruncated: false,
    };
  }

  const parsed = parseStructuredJson(trimmed);
  if (!parsed.ok) {
    return {
      ...parsed,
      category: parsed.category === "EMPTY_OUTPUT" ? "TOOL_ARGS_INVALID" : "TOOL_ARGS_INVALID",
    };
  }
  return parsed;
}

function isLikelyTruncatedJson(candidate: string): boolean {
  const openBraces = (candidate.match(/{/g) ?? []).length;
  const closeBraces = (candidate.match(/}/g) ?? []).length;
  const openBrackets = (candidate.match(/\[/g) ?? []).length;
  const closeBrackets = (candidate.match(/]/g) ?? []).length;
  if (openBraces !== closeBraces || openBrackets !== closeBrackets) {
    return true;
  }
  return /,\s*$/.test(candidate.trim());
}