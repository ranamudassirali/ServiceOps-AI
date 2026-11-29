import { describe, expect, it } from "vitest";
import type { ToolContext } from "@/lib/tools/context";
import {
  DUPLICATE_VALIDATION_UNAVAILABLE_CODE,
  findDuplicateCustomerServiceBooking,
} from "@/lib/workflows/duplicate-booking";

describe("findDuplicateCustomerServiceBooking", () => {
  it("returns unavailable when the appointments query fails", async () => {
    const ctx = {
      demoSessionId: "11111111-1111-4111-8111-111111111111",
      sessionToken: "token",
      client: {
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({ data: null, error: { message: "simulated outage" } }),
                }),
              }),
            }),
          }),
        }),
      },
    } as unknown as ToolContext;

    const result = await findDuplicateCustomerServiceBooking(ctx, {
      customerId: "22222222-2222-4222-8222-222222222222",
      serviceId: "33333333-3333-4333-8333-333333333333",
      address: { line1: "101 Main", city: "Dallas", state: "TX", postalCode: "75201" },
      slotStart: "2026-12-01T14:00:00.000Z",
      slotEnd: "2026-12-01T15:00:00.000Z",
    });

    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") {
      expect(result.code).toBe(DUPLICATE_VALIDATION_UNAVAILABLE_CODE);
      expect(result.retryable).toBe(true);
      expect(result.message.length).toBeGreaterThan(10);
    }
  });
});