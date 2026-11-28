import { NextResponse } from "next/server";
import type { DatabaseClient } from "@/lib/db/client";
import { requireServiceSupabase } from "@/lib/db/client";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { MutationRequestError } from "@/lib/http/mutation-request";
import { assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { assertTrustedMutationOrigin } from "@/lib/security/mutation-origin";
import { SecurityControlError } from "@/lib/security/security-rpc";

export type MutationRouteContext = {
  request: Request;
  scope: { demoSessionId: string; sessionToken: string };
  client: DatabaseClient;
};

export async function withMutationRoute(
  request: Request,
  handler: (ctx: MutationRouteContext) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
  } catch (err) {
    return mapThrownError(err);
  }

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
    return await handler({ request, scope, client });
  } catch (err) {
    if (err instanceof MutationRequestError) {
      const status = err.code === "BODY_TOO_LARGE" ? 413 : 400;
      return apiError(status, err.code, err.message);
    }
    if (err instanceof SecurityControlError) {
      const status = err.code === "SECURITY_RPC_UNAVAILABLE" ? 503 : 500;
      return apiError(status, err.code, err.message, { retryAfterSeconds: err.retryAfterSeconds });
    }
    return mapThrownError(err);
  }
}

export async function withOptionalSessionMutationRoute(
  request: Request,
  handler: (ctx: { request: Request; client: DatabaseClient; scope: Awaited<ReturnType<typeof resolveDemoSessionFromCookie>> }) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    assertTrustedMutationOrigin(request);
  } catch (err) {
    return mapThrownError(err);
  }

  let client: DatabaseClient;
  try {
    client = requireServiceSupabase();
  } catch {
    return apiError(503, "SUPABASE_NOT_CONFIGURED", "Supabase is not configured.");
  }

  const scope = await resolveDemoSessionFromCookie();
  try {
    return await handler({ request, client, scope });
  } catch (err) {
    if (err instanceof MutationRequestError) {
      const status = err.code === "BODY_TOO_LARGE" ? 413 : 400;
      return apiError(status, err.code, err.message);
    }
  return mapThrownError(err);
  }
}

export { assertApiRateLimit };