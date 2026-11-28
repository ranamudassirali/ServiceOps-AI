import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody, parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { approveRecoveryPlan, approveRecoverySchema } from "@/lib/workflows/recovery-orchestration";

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

    await assertApiRateLimit(client, `recovery_approve:${scope.demoSessionId}`, 10);

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = approveRecoverySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    const result = await approveRecoveryPlan(client, scope, runId, parsed.data);
    if (!result.ok) {
      const status =
        result.code === "RPC_NOT_DEPLOYED" ? 503 : result.code === "INVALID_STATE" ? 409 : 400;
      return NextResponse.json(result, { status });
    }
    return NextResponse.json(result);
  });
}