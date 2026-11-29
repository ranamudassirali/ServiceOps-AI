import { NextResponse } from "next/server";
import type { DatabaseClient } from "@/lib/db/client";
import { requireServiceSupabase } from "@/lib/db/client";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";

export type ReadSessionRouteContext = {
  scope: { demoSessionId: string; sessionToken: string };
  client: DatabaseClient;
};

export async function withReadSessionRoute(
  handler: (ctx: ReadSessionRouteContext) => Promise<NextResponse>,
): Promise<NextResponse> {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return apiError(401, "NO_SESSION", "Initialize a demo session first.");
  }

  let client: DatabaseClient;
  try {
    client = requireServiceSupabase();
  } catch {
    return apiError(503, "SUPABASE_NOT_CONFIGURED", "Supabase is not configured.");
  }

  try {
    await assertApiRateLimit(
      client,
      `customer_read:${scope.demoSessionId}`,
      API_RATE_LIMITS.readPerSession1m,
      60,
    );
    return await handler({ scope, client });
  } catch (err) {
    return mapThrownError(err);
  }
}