import type { ToolContext } from "@/lib/tools/context";
import { normalizeAddressKey } from "@/lib/workflows/request-grounding";
import type { AddressJson, AppointmentRow } from "@/types/database";

const ACTIVE_STATUSES: AppointmentRow["status"][] = ["scheduled", "confirmed", "in_progress", "rescheduled"];

export const DUPLICATE_VALIDATION_UNAVAILABLE_CODE = "DUPLICATE_VALIDATION_UNAVAILABLE" as const;

export type DuplicateBookingCheck =
  | { status: "clear" }
  | {
      status: "duplicate";
      message: string;
      existingAppointmentId: string;
      existingScheduledStart: string;
      existingScheduledEnd: string;
    }
  | {
      status: "unavailable";
      code: typeof DUPLICATE_VALIDATION_UNAVAILABLE_CODE;
      message: string;
      retryable: true;
    };

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const a0 = new Date(aStart).getTime();
  const a1 = new Date(aEnd).getTime();
  const b0 = new Date(bStart).getTime();
  const b1 = new Date(bEnd).getTime();
  return a0 < b1 && b0 < a1;
}

const DUPLICATE_LOOKUP_UNAVAILABLE_MESSAGE =
  "We could not verify whether an overlapping appointment already exists. Please try again in a moment.";

export async function findDuplicateCustomerServiceBooking(
  ctx: ToolContext,
  params: {
    customerId: string;
    serviceId: string;
    address: AddressJson;
    slotStart: string;
    slotEnd: string;
    excludeAppointmentId?: string;
  },
): Promise<DuplicateBookingCheck> {
  const addressKey = normalizeAddressKey(params.address);

  const { data, error } = await ctx.client
    .from("appointments")
    .select("id, scheduled_start, scheduled_end, status, address_json, service_id, services ( name, code )")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("customer_id", params.customerId)
    .eq("service_id", params.serviceId)
    .in("status", ACTIVE_STATUSES);

  if (error) {
    return {
      status: "unavailable",
      code: DUPLICATE_VALIDATION_UNAVAILABLE_CODE,
      message: DUPLICATE_LOOKUP_UNAVAILABLE_MESSAGE,
      retryable: true,
    };
  }

  for (const row of data ?? []) {
    if (params.excludeAppointmentId && row.id === params.excludeAppointmentId) continue;
    const rowAddress = row.address_json as AddressJson;
    const rowKey = normalizeAddressKey({
      line1: rowAddress.line1,
      city: rowAddress.city,
      state: rowAddress.state,
      postalCode: rowAddress.postalCode,
    });
    if (rowKey !== addressKey) continue;
    if (!rangesOverlap(params.slotStart, params.slotEnd, row.scheduled_start, row.scheduled_end)) continue;
    const servicesRaw = row.services as unknown;
    const service = Array.isArray(servicesRaw) ? servicesRaw[0] : servicesRaw;
    const serviceName =
      service && typeof service === "object" && "name" in service
        ? String((service as { name?: string }).name ?? "")
        : "";
    const startLabel = new Date(row.scheduled_start as string).toLocaleString("en-US", {
      timeZone: "America/Chicago",
    });
    const label = serviceName ? `${serviceName}` : "this service";
    return {
      status: "duplicate",
      existingAppointmentId: row.id as string,
      existingScheduledStart: row.scheduled_start as string,
      existingScheduledEnd: row.scheduled_end as string,
      message: `You already have ${label} scheduled at this address around ${startLabel} (America/Chicago). Pick a different time or view your existing appointment.`,
    };
  }

  return { status: "clear" };
}