export type ParsedHttpJson<T> =
  | { ok: true; status: number; contentType: string | null; data: T }
  | { ok: false; status: number; contentType: string | null; error: string; bodySnippet?: string };

export async function parseJsonResponse<T = Record<string, unknown>>(
  response: Response,
): Promise<ParsedHttpJson<T>> {
  const contentType = response.headers.get("content-type");
  const raw = await response.text();
  if (!raw.trim()) {
    return {
      ok: false,
      status: response.status,
      contentType,
      error: "Empty response body",
    };
  }
  try {
    return {
      ok: true,
      status: response.status,
      contentType,
      data: JSON.parse(raw) as T,
    };
  } catch {
    return {
      ok: false,
      status: response.status,
      contentType,
      error: "Response was not valid JSON",
      bodySnippet: raw.slice(0, 120),
    };
  }
}