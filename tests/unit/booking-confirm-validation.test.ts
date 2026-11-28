import { describe, expect, it } from "vitest";
import { confirmBookingBodySchema } from "@/lib/validation/booking-confirm";
import { normalizeAgentToolInput } from "@/lib/agents/tool-input-normalize";

describe("confirmBookingBodySchema", () => {
  it("requires explicit confirmation and idempotency key", () => {
    expect(
      confirmBookingBodySchema.safeParse({
        customerConfirmed: true,
        idempotencyKey: "confirm-run-12345678",
      }).success,
    ).toBe(true);
    expect(
      confirmBookingBodySchema.safeParse({
        customerConfirmed: true,
        idempotencyKey: "short",
      }).success,
    ).toBe(false);
  });
});

describe("normalizeAgentToolInput supervisor scheduling", () => {
  it("maps snake_case validateBooking fields", () => {
    const out = normalizeAgentToolInput("validateBooking", {
      customer_id: "00000000-0000-0000-0000-000000000001",
      service_id: "00000000-0000-0000-0000-000000000002",
      technician_id: "00000000-0000-0000-0000-000000000003",
      slot_start: "2026-12-04T13:00:00.000Z",
      slot_end: "2026-12-04T14:00:00.000Z",
      quoted_price_cents: 8900,
      address: { line1: "1", city: "Dallas", state: "TX", postalCode: "75201" },
      customer_confirmed: false,
    }) as Record<string, unknown>;
    expect(out.customerId).toBeTruthy();
    expect(out.slotStart).toBeTruthy();
    expect(out.customerConfirmed).toBe(false);
  });
});