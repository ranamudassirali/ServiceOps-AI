import { NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/client";
import { getServerEnv } from "@/lib/env";
import { mapThrownError } from "@/lib/http/api-error";
import { assertApiRateLimit, API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import { getOrCreateDemoSession, resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { demoSessionInitRequiresCreationQuota } from "@/lib/security/demo-session-init";
import { assertTrustedMutationOrigin } from "@/lib/security/mutation-origin";
import { trustedRequestSourceKey } from "@/lib/security/request-source";

/** Server-authoritative check — valid cookie session without creation quota. */
export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json(
      { active: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    {
      active: true,
      demoSessionId: scope.demoSessionId,
      initialized: true,
      reused: true,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  try {
    assertTrustedMutationOrigin(request);
  } catch (err) {
    return mapThrownError(err);
  }

  const env = getServerEnv();
  if (env.DEMO_INIT_API_KEY) {
    const provided = request.headers.get("x-demo-init-key");
    if (provided !== env.DEMO_INIT_API_KEY) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: "Demo initialization requires a valid init key." },
        { status: 403 },
      );
    }
  }
  if (!getServiceSupabase()) {
    return NextResponse.json(
      {
        error: "SUPABASE_NOT_CONFIGURED",
        message:
          "Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, then run migrations in the Supabase SQL Editor.",
      },
      { status: 503 },
    );
  }

  const existing = await resolveDemoSessionFromCookie();

  if (existing) {
    return NextResponse.json(
      {
        demoSessionId: existing.demoSessionId,
        initialized: true,
        reused: true,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const client = getServiceSupabase();
  if (client && demoSessionInitRequiresCreationQuota(existing)) {
    try {
      const sourceKey = trustedRequestSourceKey(request);
      await assertApiRateLimit(
        client,
        `demo_init:${sourceKey}`,
        API_RATE_LIMITS.sessionInitPerSource10m,
        API_RATE_LIMITS.windowSeconds,
      );
    } catch (err) {
      return mapThrownError(err);
    }
  }

  try {
    const session = await getOrCreateDemoSession();
    return NextResponse.json({
      demoSessionId: session.demoSessionId,
      initialized: session.initialized,
      reused: false,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to initialize demo session";
    return NextResponse.json({ error: "SESSION_INIT_FAILED", message }, { status: 500 });
  }
}