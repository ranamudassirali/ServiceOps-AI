import { describe, expect, it } from "vitest";
import {
  computeCustomerAppointmentCounts,
  filterCustomerAppointments,
  formatCustomerServicePrice,
  isAppointmentPastForFilter,
  isAppointmentUpcoming,
  isPastScheduledNotCompleted,
  sortCustomerAppointments,
  type CustomerAppointmentListItem,
} from "@/lib/customer/customer-appointments";

const now = new Date("2026-06-15T18:00:00.000Z").getTime();
const future = "2026-07-01T14:00:00.000Z";
const past = "2026-05-01T14:00:00.000Z";

function row(
  overrides: Partial<CustomerAppointmentListItem> & Pick<CustomerAppointmentListItem, "id" | "status" | "scheduledStart">,
): CustomerAppointmentListItem {
  return {
    serviceCode: "AC_DIAG",
    serviceName: "Diagnostic",
    scheduledEnd: overrides.scheduledStart,
    durationMinutes: 60,
    technicianName: "Tech",
    address: { line1: "1 Main", city: "Dallas", state: "TX", postalCode: "75201" },
    addressLabel: "1 Main, Dallas, TX 75201",
    quotedPriceCents: 8900,
    requiresEstimate: false,
    priceLabel: "$89.00",
    reference: overrides.id,
    isUpcoming: isAppointmentUpcoming(overrides.status, overrides.scheduledStart, now),
    isCompleted: overrides.status === "completed",
    isCancelled: overrides.status === "cancelled",
    isPastScheduled: isPastScheduledNotCompleted(overrides.status, overrides.scheduledStart, now),
    statusLabel: overrides.status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    ...overrides,
  };
}

describe("customer appointment classification", () => {
  it("treats future scheduled visits as upcoming", () => {
    expect(isAppointmentUpcoming("scheduled", future, now)).toBe(true);
    expect(isAppointmentUpcoming("confirmed", future, now)).toBe(true);
  });

  it("excludes cancelled and completed from upcoming", () => {
    expect(isAppointmentUpcoming("cancelled", future, now)).toBe(false);
    expect(isAppointmentUpcoming("completed", future, now)).toBe(false);
  });

  it("distinguishes past scheduled from completed", () => {
    expect(isPastScheduledNotCompleted("scheduled", past, now)).toBe(true);
    expect(isPastScheduledNotCompleted("completed", past, now)).toBe(false);
    expect(isAppointmentPastForFilter("scheduled", past, now)).toBe(true);
    expect(isAppointmentPastForFilter("completed", future, now)).toBe(true);
  });

  it("formats estimate catalogue pricing", () => {
    expect(formatCustomerServicePrice(0, true)).toBe("Estimate required");
    expect(formatCustomerServicePrice(8900, false)).toBe("$89.00");
  });
});

describe("customer appointment filters and sorting", () => {
  const items = [
    row({ id: "a", status: "scheduled", scheduledStart: "2026-08-01T14:00:00.000Z" }),
    row({ id: "b", status: "completed", scheduledStart: "2026-04-10T14:00:00.000Z" }),
    row({ id: "c", status: "scheduled", scheduledStart: "2026-06-20T14:00:00.000Z" }),
    row({ id: "d", status: "cancelled", scheduledStart: "2026-03-05T14:00:00.000Z" }),
    row({ id: "e", status: "scheduled", scheduledStart: past }),
  ];

  it("filters upcoming by status and time", () => {
    const upcoming = filterCustomerAppointments(items, "upcoming", now);
    expect(upcoming.map((i) => i.id)).toEqual(["a", "c"]);
  });

  it("filters past including completed, cancelled, and elapsed scheduled", () => {
    const pastItems = filterCustomerAppointments(items, "past", now);
    expect(pastItems.map((i) => i.id).sort()).toEqual(["b", "d", "e"]);
  });

  it("sorts upcoming nearest first and past most recent first", () => {
    const upcomingSorted = sortCustomerAppointments(
      filterCustomerAppointments(items, "upcoming", now),
      "upcoming",
      now,
    );
    expect(upcomingSorted.map((i) => i.id)).toEqual(["c", "a"]);

    const pastSorted = sortCustomerAppointments(
      filterCustomerAppointments(items, "past", now),
      "past",
      now,
    );
    expect(pastSorted.map((i) => i.id)).toEqual(["e", "b", "d"]);
  });

  it("computes summary counts from real classification flags", () => {
    const counts = computeCustomerAppointmentCounts(items);
    expect(counts.upcoming).toBe(2);
    expect(counts.completed).toBe(1);
    expect(counts.cancelled).toBe(1);
  });
});

describe("customer-safe list shape", () => {
  it("list item keys exclude internal database identifiers", () => {
    const item = row({ id: "11111111-1111-4111-8111-111111111111", status: "scheduled", scheduledStart: future });
    const keys = Object.keys(item);
    expect(keys).not.toContain("demo_session_id");
    expect(keys).not.toContain("customer_id");
    expect(keys).not.toContain("technician_id");
    expect(keys).not.toContain("service_request_id");
  });
});