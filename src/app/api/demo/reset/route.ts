import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { mapThrownError } from "@/lib/http/api-error";
import { assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { resetDemoSession, resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { assertTrustedMutationOrigin } from "@/lib/security/mutation-origin";

export async function POST(request: Request) {
  try {
    assertTrustedMutationOrigin(request);
  } catch (err) {
    return mapThrownError(err);
  }

  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }

  let client;
  try {
    client = requireServiceSupabase();
    await assertApiRateLimit(client, `demo_reset:${scope.demoSessionId}`, 2);
  } catch (err) {
    if (err instanceof Error && err.message.includes("Supabase")) {
      return NextResponse.json(
        { error: "SUPABASE_NOT_CONFIGURED", message: "Supabase is not configured." },
        { status: 503 },
      );
    }
    return mapThrownError(err);
  }

  try {
    const resetScope = await resetDemoSession();
    return NextResponse.json({ demoSessionId: resetScope.demoSessionId, reset: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reset failed";
    return NextResponse.json({ error: "SESSION_RESET_FAILED", message }, { status: 500 });
  }
}