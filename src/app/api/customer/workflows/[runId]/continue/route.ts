import { NextResponse } from "next/server";
import { z } from "zod";
import { mapThrownError, apiError } from "@/lib/http/api-error";
import { readMutationJsonBody, parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import { assertCustomerPortalWorkflowAccess, CustomerPortalAccessError } from "@/lib/customer/workflow-access";
import { jsonFromBookingWorkflowResult } from "@/lib/http/booking-workflow-response";
import { PortalCustomerRequiredError, requirePortalCustomerFromCookie } from "@/lib/customer/require-portal-customer";
import { continueBookingAfterClarification } from "@/lib/workflows/booking-preparation";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import { getWorkflowRun } from "@/lib/workflows/persistence";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";

const continueSchema = z.object({
  clarificationResponse: z.string().min(1).max(2000),
});

type Params = { params: Promise<{ runId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { runId: runIdParam } = await params;

  return withMutationRoute(request, async ({ scope, client }) => {
    let portalCustomer;
    try {
      portalCustomer = await requirePortalCustomerFromCookie(client, scope.demoSessionId);
    } catch (err) {
      if (err instanceof PortalCustomerRequiredError) {
        return apiError(401, err.code, err.message);
      }
      throw err;
    }

    let runId: string;
    try {
      runId = parseStrictUuidParam(runIdParam, "runId");
    } catch (err) {
      return mapThrownError(err);
    }

    await assertApiRateLimit(client, `customer_workflow_continue:${scope.demoSessionId}`, API_RATE_LIMITS.workflowContinuePerSession10m);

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

    const existing = await getWorkflowRun(client, runId, scope.demoSessionId);
    if (!existing) {
      return apiError(404, "NOT_FOUND", "Workflow not found");
    }
    try {
      assertCustomerPortalWorkflowAccess(existing.state_json as BookingWorkflowState, portalCustomer.id);
    } catch (err) {
      if (err instanceof CustomerPortalAccessError) {
        return apiError(403, err.code, err.message);
      }
      throw err;
    }

    try {
      const result = await continueBookingAfterClarification(
        client,
        scope,
        runId,
        parsed.data.clarificationResponse,
      );
      return NextResponse.json(jsonFromBookingWorkflowResult(result, false));
    } catch (err) {
      if (err instanceof AgentParseError) {
        return apiError(422, "AGENT_PARSE_FAILED", err.userMessage, { category: err.diagnostics.category });
      }
      const message = err instanceof Error ? err.message : "Continue failed";
      return apiError(400, "CONTINUE_FAILED", message);
    }
  });
}