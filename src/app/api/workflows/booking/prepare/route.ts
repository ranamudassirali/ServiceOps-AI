import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import {
  runBookingPreparationWorkflow,
  startBookingInputSchema,
} from "@/lib/workflows/booking-preparation";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { SecurityControlError } from "@/lib/security/security-rpc";

export async function POST(request: Request) {
  return withMutationRoute(request, async ({ scope, client }) => {
    await assertApiRateLimit(
      client,
      `booking_prepare:${scope.demoSessionId}`,
      API_RATE_LIMITS.bookingPreparePerSession10m,
    );

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = startBookingInputSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    try {
      const result = await runBookingPreparationWorkflow(client, scope, parsed.data);
      return NextResponse.json({
        runId: result.runId,
        status: result.status,
        executionMode: result.state.executionMode,
        customerFacingResponse: result.state.customerFacingResponse,
        clarificationQuestion: result.state.clarificationQuestion,
        proposal: result.state.proposal,
        supervisor: result.state.supervisor,
        escalated: result.state.status === "escalated",
        simulated: result.state.executionMode === "mock",
      });
    } catch (err) {
      if (err instanceof AgentParseError) {
        return apiError(422, "AGENT_PARSE_FAILED", err.userMessage, {
          category: err.diagnostics.category,
          workflowRunId: err.diagnostics.workflowRunId,
        });
      }
      if (err instanceof SecurityControlError) {
        return mapThrownError(err);
      }
      const message = err instanceof Error ? err.message : "Workflow failed";
      if (message === "ACTIVE_WORKFLOW_EXISTS" || message.includes("WORKFLOW_BUSY")) {
        return apiError(409, "ACTIVE_WORKFLOW_EXISTS", message);
      }
      return apiError(500, "WORKFLOW_FAILED", "Workflow preparation failed.");
    }
  });
}