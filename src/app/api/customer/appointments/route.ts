import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CUSTOMER_APPOINTMENT_TIMEZONE,
  listCustomerAppointmentsForSession,
  type CustomerAppointmentFilter,
} from "@/lib/customer/customer-appointments";
import { PortalCustomerRequiredError, requirePortalCustomerFromCookie } from "@/lib/customer/require-portal-customer";
import { apiError } from "@/lib/http/api-error";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";

const filterSchema = z.enum(["upcoming", "past", "all"]).catch("all");

export async function GET(request: Request) {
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

    const url = new URL(request.url);
    const filterParam = url.searchParams.get("filter");
    const filter: CustomerAppointmentFilter = filterSchema.parse(filterParam ?? "all");

    const result = await listCustomerAppointmentsForSession(
      client,
      scope.demoSessionId,
      portalCustomer.id,
      filter,
    );

    return NextResponse.json(
      {
        filter,
        counts: result.counts,
        appointments: result.appointments,
        timezone: CUSTOMER_APPOINTMENT_TIMEZONE,
        disclaimer: "Synthetic demo data scoped to your demo session and selected profile.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}