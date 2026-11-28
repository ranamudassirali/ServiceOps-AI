import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { reportDisruptionInputSchema, reportTechnicianDisruption } from "@/lib/workflows/disruptions";
import { listActiveDisruptionsForSession } from "@/lib/workflows/recovery-session-context";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { requireServiceSupabase } from "@/lib/db/client";

export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return apiError(401, "NO_SESSION", "Initialize a demo session first.");
  }
  const client = requireServiceSupabase();
  try {
    const disruptions = await listActiveDisruptionsForSession(client, scope.demoSessionId);
    return NextResponse.json({ disruptions });
  } catch {
    return apiError(500, "LOAD_FAILED", "Failed to load disruptions.");
  }
}

export async function POST(request: Request) {
  return withMutationRoute(request, async ({ scope, client }) => {
    await assertApiRateLimit(client, `disruption_create:${scope.demoSessionId}`, 5);

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = reportDisruptionInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    try {
      const disruption = await reportTechnicianDisruption(
        { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken },
        parsed.data,
      );
      return NextResponse.json({ disruptionId: disruption.id, disruption });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed";
      if (message === "ACTIVE_DISRUPTION_EXISTS") {
        return apiError(409, "ACTIVE_DISRUPTION_EXISTS", message);
      }
      return apiError(500, "DISRUPTION_FAILED", "Disruption creation failed.");
    }
  });
}