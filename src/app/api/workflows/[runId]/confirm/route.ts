import { NextResponse } from "next/server";
import { mapThrownError, apiError } from "@/lib/http/api-error";
import { readMutationJsonBody, parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { confirmBookingBodySchema } from "@/lib/validation/booking-confirm";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";

type Params = { params: Promise<{ runId: string }> };

/** Operations Console booking confirmation — no customer portal ownership gate. */
export async function POST(request: Request, { params }: Params) {
  const { runId: runIdParam } = await params;

  return withMutationRoute(request, async ({ scope, client }) => {
    let runId: string;
    try {
      runId = parseStrictUuidParam(runIdParam, "runId");
    } catch (err) {
      return mapThrownError(err);
    }

    await assertApiRateLimit(client, `booking_confirm:${scope.demoSessionId}`, 10);

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = confirmBookingBodySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    const result = await runBookingConfirmation(client, scope, runId, parsed.data);

    if (!result.ok) {
      const status =
        result.code === "NOT_FOUND"
          ? 404
          : result.code === "DUPLICATE_VALIDATION_UNAVAILABLE"
            ? 503
            : result.code === "CONFIRMATION_REQUIRED" || result.code === "INVALID_STATE"
              ? 400
              : result.code === "SCHEDULE_CONFLICT" ||
                  result.code === "PRICE_MISMATCH" ||
                  result.code === "STALE_PROPOSAL" ||
                  result.code === "DUPLICATE_CUSTOMER_APPOINTMENT"
                ? 409
                : 422;
      return NextResponse.json(result, { status });
    }

    return NextResponse.json(result);
  });
}