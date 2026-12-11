import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { mapBookingPrepareWorkflowError } from "@/lib/http/booking-prepare-route-error";
import { readMutationJsonBody } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import { jsonFromBookingWorkflowResult } from "@/lib/http/booking-workflow-response";
import {
  runBookingPreparationWorkflow,
  startBookingInputSchema,
} from "@/lib/workflows/booking-preparation";

/** Operations Console booking preparation — ignores customer portal demo identity cookie. */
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
      const result = await runBookingPreparationWorkflow(client, scope, parsed.data, {
        bookingChannel: "operations",
      });
      return NextResponse.json(jsonFromBookingWorkflowResult(result, true));
    } catch (err) {
      return mapBookingPrepareWorkflowError(err);
    }
  });
}