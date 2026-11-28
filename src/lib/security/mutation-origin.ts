const LOCAL_ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function configuredOrigins(): Set<string> {
  const values = process.env.ALLOWED_APP_ORIGINS?.split(",").map((v) => v.trim()).filter(Boolean) ?? [];
  return new Set(values);
}

/** Reject obvious cross-site browser mutations; server-to-server calls without Origin pass. */
export function assertTrustedMutationOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) {
    return;
  }
  const allowed = new Set([...LOCAL_ORIGINS, ...configuredOrigins()]);
  if (process.env.VERCEL_URL) {
    allowed.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.NEXT_PUBLIC_APP_URL) {
    allowed.add(process.env.NEXT_PUBLIC_APP_URL);
  }
  if (!allowed.has(origin)) {
    throw new Error("UNTRUSTED_ORIGIN");
  }
}