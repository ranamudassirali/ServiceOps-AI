import { NextResponse } from "next/server";
import { z } from "zod";
import { mapThrownError, apiError } from "@/lib/http/api-error";
import { readMutationJsonBody, parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import { jsonFromBookingWorkflowResult } from "@/lib/http/booking-workflow-response";
import { continueBookingAfterClarification } from "@/lib/workflows/booking-preparation";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";

const continueSchema = z.object({
  clarificationResponse: z.string().min(1).max(2000),
});

type Params = { params: Promise<{ runId: string }> };

/** Operations Console workflow continuation — full operator payload. */
export async function POST(request: Request, { params }: Params) {
  const { runId: runIdParam } = await params;

  return withMutationRoute(request, async ({ scope, client }) => {
    let runId: string;
    try {
      runId = parseStrictUuidParam(runIdParam, "runId");
    } catch (err) {
      return mapThrownError(err);
    }

    await assertApiRateLimit(client, `workflow_continue:${scope.demoSessionId}`, API_RATE_LIMITS.workflowContinuePerSession10m);

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = continueSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    try {
      const result = await continueBookingAfterClarification(
        client,
        scope,
        runId,
        parsed.data.clarificationResponse,
      );
      return NextResponse.json(jsonFromBookingWorkflowResult(result, true));
    } catch (err) {
      if (err instanceof AgentParseError) {
        return apiError(422, "AGENT_PARSE_FAILED", err.userMessage, { category: err.diagnostics.category });
      }
      const message = err instanceof Error ? err.message : "Continue failed";
      return apiError(400, "CONTINUE_FAILED", message);
    }
  });
}