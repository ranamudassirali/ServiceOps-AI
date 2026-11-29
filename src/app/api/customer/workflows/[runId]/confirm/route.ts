import { NextResponse } from "next/server";
import { mapThrownError, apiError } from "@/lib/http/api-error";
import { readMutationJsonBody, parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { confirmBookingBodySchema } from "@/lib/validation/booking-confirm";
import {
  assertCustomerPortalWorkflowAccess,
  CustomerPortalAccessError,
} from "@/lib/customer/workflow-access";
import { validatePortalProposalCustomer } from "@/lib/customer/portal-proposal-guard";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import { getWorkflowRun } from "@/lib/workflows/persistence";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";
import { PortalCustomerRequiredError, requirePortalCustomerFromCookie } from "@/lib/customer/require-portal-customer";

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

    await assertApiRateLimit(client, `customer_booking_confirm:${scope.demoSessionId}`, 10);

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

    const existing = await getWorkflowRun(client, runId, scope.demoSessionId);
    if (!existing) {
      return NextResponse.json(
        { ok: false, runId, status: "not_found", code: "NOT_FOUND", message: "Workflow not found" },
        { status: 404 },
      );
    }

    const state = existing.state_json as BookingWorkflowState;
    try {
      assertCustomerPortalWorkflowAccess(state, portalCustomer.id);
    } catch (err) {
      if (err instanceof CustomerPortalAccessError) {
        return NextResponse.json(
          { ok: false, runId, status: existing.status, code: err.code, message: err.message },
          { status: 403 },
        );
      }
      throw err;
    }

    const proposalGuard = validatePortalProposalCustomer(state);
    if (!proposalGuard.ok) {
      return NextResponse.json(
        {
          ok: false,
          runId,
          status: existing.status,
          code: proposalGuard.code,
          message: proposalGuard.message,
        },
        { status: 409 },
      );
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

    return NextResponse.json({
      ok: true,
      runId: result.runId,
      status: result.status,
      appointmentId: result.appointmentId,
      message: result.message,
      replayed: result.replayed,
    });
  });
}