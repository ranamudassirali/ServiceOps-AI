export type DemoSessionBootstrapResult =
  | { ok: true }
  | {
      ok: false;
      code: string;
      message: string;
      retryAfterSeconds?: number;
    };

let inflight: Promise<DemoSessionBootstrapResult> | null = null;
let sessionKnownActive = false;
let rateLimitedUntilMs = 0;

function parseRetryAfterSeconds(res: Response, body: { retryAfterSeconds?: number }): number | undefined {
  const header = res.headers.get("Retry-After");
  if (header) {
    const parsed = Number.parseInt(header, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return body.retryAfterSeconds;
}

/** Deduplicate session bootstrap; prefer GET reuse before POST create. */
export async function ensureDemoSessionInitialized(): Promise<DemoSessionBootstrapResult> {
  if (sessionKnownActive) {
    return { ok: true };
  }

  const now = Date.now();
  if (rateLimitedUntilMs > now) {
    const retryAfterSeconds = Math.ceil((rateLimitedUntilMs - now) / 1000);
    return {
      ok: false,
      code: "RATE_LIMITED",
      message: "Too many demo session requests. Try again when the timer elapses.",
      retryAfterSeconds,
    };
  }

  if (inflight) {
    return inflight;
  }

  inflight = (async (): Promise<DemoSessionBootstrapResult> => {
    try {
      const probe = await fetch("/api/demo/session", { cache: "no-store" });
      if (probe.ok) {
        const probeBody = (await probe.json()) as { active?: boolean };
        if (probeBody.active) {
          sessionKnownActive = true;
          return { ok: true };
        }
      }

      const res = await fetch("/api/demo/session", { method: "POST" });
      const body = (await res.json()) as {
        message?: string;
        error?: string;
        retryAfterSeconds?: number;
        reused?: boolean;
      };

      if (res.ok) {
        sessionKnownActive = true;
        return { ok: true };
      }

      if (res.status === 429 || body.error === "RATE_LIMITED") {
        const retryAfterSeconds = parseRetryAfterSeconds(res, body) ?? API_RATE_LIMIT_FALLBACK_SECONDS;
        rateLimitedUntilMs = Date.now() + retryAfterSeconds * 1000;
        return {
          ok: false,
          code: "RATE_LIMITED",
          message: body.message ?? "Too many requests. Try again shortly.",
          retryAfterSeconds,
        };
      }

      return {
        ok: false,
        code: body.error ?? "SESSION_INIT_FAILED",
        message: body.message ?? "Could not start demo session",
      };
    } catch {
      return {
        ok: false,
        code: "SESSION_INIT_FAILED",
        message: "Could not start demo session",
      };
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/** Call when customer APIs report NO_SESSION so the next navigation can re-bootstrap. */
export function invalidateDemoSessionBootstrapCache(): void {
  sessionKnownActive = false;
}

export function getDemoSessionRateLimitCooldownMs(): number {
  return Math.max(0, rateLimitedUntilMs - Date.now());
}

const API_RATE_LIMIT_FALLBACK_SECONDS = 600;