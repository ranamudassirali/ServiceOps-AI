import { NextResponse } from "next/server";
import { buildCustomerPortalWorkflowPayload } from "@/lib/customer/portal-payload";
import { PortalCustomerRequiredError, requirePortalCustomerFromCookie } from "@/lib/customer/require-portal-customer";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";
import {
  listRecentBookingRuns,
  pickRestorablePortalWorkflow,
  toWorkflowRunRecord,
} from "@/lib/workflows/booking-workflow-query";

/** Restores the latest in-flight or completed customer-portal workflow for the bound demo customer. */
export async function GET() {
  return withReadSessionRoute(async ({ scope, client }) => {
    let portalCustomer;
    try {
      portalCustomer = await requirePortalCustomerFromCookie(client, scope.demoSessionId);
    } catch (err) {
      if (err instanceof PortalCustomerRequiredError) {
        return NextResponse.json({ workflow: null, reason: "NO_DEMO_IDENTITY" });
      }
      throw err;
    }

    const rows = await listRecentBookingRuns(client, scope.demoSessionId);
    const picked = pickRestorablePortalWorkflow(rows, portalCustomer.id);
    if (!picked) {
      return NextResponse.json({ workflow: null });
    }

    const payload = buildCustomerPortalWorkflowPayload(toWorkflowRunRecord(picked));
    return NextResponse.json({
      workflow: {
        ...payload,
        appointmentId: picked.state_json.booking?.appointmentId ?? payload.proposal?.appointmentId,
      },
    });
  });
}