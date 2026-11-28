import { createHash } from "node:crypto";

/** Privacy-conscious stable key for abuse limits (not solely IP). */
export function trustedRequestSourceKey(request: Request): string {
  const vercelId = request.headers.get("x-vercel-id");
  if (vercelId) {
    return createHash("sha256").update(`vercel:${vercelId}`).digest("hex").slice(0, 32);
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const firstHop = forwarded.split(",")[0]?.trim();
    if (firstHop) {
      return createHash("sha256").update(`xff:${firstHop}`).digest("hex").slice(0, 32);
    }
  }

  return createHash("sha256").update("unknown-source").digest("hex").slice(0, 32);
}