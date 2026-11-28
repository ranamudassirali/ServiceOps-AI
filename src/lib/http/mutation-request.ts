import { z } from "zod";

export const MAX_MUTATION_BODY_BYTES = 65_536;

export class MutationRequestError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "MutationRequestError";
  }
}

export async function readMutationJsonBody(request: Request): Promise<unknown> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const bytes = Number(contentLength);
    if (Number.isFinite(bytes) && bytes > MAX_MUTATION_BODY_BYTES) {
      throw new MutationRequestError("BODY_TOO_LARGE", "Request body exceeds size limit.");
    }
  }

  const raw = await request.text();
  if (raw.length > MAX_MUTATION_BODY_BYTES) {
    throw new MutationRequestError("BODY_TOO_LARGE", "Request body exceeds size limit.");
  }
  if (raw.trim() === "") {
    return {};
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new MutationRequestError("INVALID_JSON", "Request body must be valid JSON.");
  }
}

export function parseStrictUuidParam(value: string, label: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) {
    throw new MutationRequestError("INVALID_INPUT", `${label} must be a valid UUID.`);
  }
  return parsed.data;
}