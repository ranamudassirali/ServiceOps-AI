import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody, parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { rejectRecoveryPlan, rejectRecoverySchema } from "@/lib/workflows/recovery-orchestration";

type Params = { params: Promise<{ runId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { runId: runIdParam } = await params;

  return withMutationRoute(request, async ({ scope, client }) => {
    let runId: string;
    try {
      runId = parseStrictUuidParam(runIdParam, "runId");
    } catch (err) {
      return mapThrownError(err);
    }

    await assertApiRateLimit(client, `recovery_reject:${scope.demoSessionId}`, 10);

    let body: unknown = {};
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = rejectRecoverySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    try {
      await rejectRecoveryPlan(client, scope, runId, parsed.data);
      return NextResponse.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Reject failed";
      return apiError(400, "REJECT_FAILED", message);
    }
  });
}