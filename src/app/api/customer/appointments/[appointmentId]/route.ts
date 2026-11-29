import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CUSTOMER_APPOINTMENT_TIMEZONE,
  getCustomerAppointmentForSession,
} from "@/lib/customer/customer-appointments";
import { PortalCustomerRequiredError, requirePortalCustomerFromCookie } from "@/lib/customer/require-portal-customer";
import { apiError } from "@/lib/http/api-error";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";

const idSchema = z.string().uuid();

type RouteContext = { params: Promise<{ appointmentId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  return withReadSessionRoute(async ({ scope, client }) => {
    let portalCustomer;
    try {
      portalCustomer = await requirePortalCustomerFromCookie(client, scope.demoSessionId);
    } catch (err) {
      if (err instanceof PortalCustomerRequiredError) {
        return apiError(401, err.code, err.message);
      }
      throw err;
    }

    const { appointmentId: rawId } = await context.params;
    const parsed = idSchema.safeParse(rawId);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", "Invalid appointment reference.");
    }

    const appointment = await getCustomerAppointmentForSession(
      client,
      scope.demoSessionId,
      portalCustomer.id,
      parsed.data,
    );

    if (!appointment) {
      return apiError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found for your profile.");
    }

    return NextResponse.json(
      {
        appointment,
        timezone: CUSTOMER_APPOINTMENT_TIMEZONE,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}