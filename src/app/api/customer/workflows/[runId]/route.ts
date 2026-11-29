import { NextResponse } from "next/server";
import { buildCustomerPortalWorkflowPayload } from "@/lib/customer/portal-payload";
import {
  assertCustomerPortalWorkflowAccess,
  CustomerPortalAccessError,
} from "@/lib/customer/workflow-access";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import { getWorkflowRunById } from "@/lib/workflows/workflow-run-read";
import { apiError } from "@/lib/http/api-error";
import { parseStrictUuidParam } from "@/lib/http/mutation-request";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";
import { resolveDemoCustomerFromCookie } from "@/lib/security/demo-customer-identity";

type Params = { params: Promise<{ runId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { runId: runIdParam } = await params;

  return withReadSessionRoute(async ({ scope, client }) => {
    let runId: string;
    try {
      runId = parseStrictUuidParam(runIdParam, "runId");
    } catch {
      return apiError(400, "INVALID_INPUT", "Invalid workflow id");
    }

    const row = await getWorkflowRunById(client, runId, scope.demoSessionId);
    if (!row || row.workflow_type !== "booking") {
      return apiError(404, "NOT_FOUND", "Booking request not found.");
    }

    const portalCustomer = await resolveDemoCustomerFromCookie(client, scope.demoSessionId);
    if (!portalCustomer) {
      return apiError(401, "NO_DEMO_IDENTITY", "Select a demo customer profile first.");
    }

    try {
      assertCustomerPortalWorkflowAccess(row.state_json as BookingWorkflowState, portalCustomer.id);
    } catch (err) {
      if (err instanceof CustomerPortalAccessError) {
        return apiError(403, err.code, err.message);
      }
      throw err;
    }

    return NextResponse.json(buildCustomerPortalWorkflowPayload(row));
  });
}