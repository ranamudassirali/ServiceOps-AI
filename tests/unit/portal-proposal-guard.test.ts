import { describe, expect, it } from "vitest";
import { validatePortalProposalCustomer } from "@/lib/customer/portal-proposal-guard";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";

function baseState(overrides: Partial<BookingWorkflowState>): BookingWorkflowState {
  return {
    runId: "run",
    demoSessionId: "sess",
    customerRequest: "test",
    scenarioId: "generic",
    executionMode: "mock",
    stage: "supervision",
    status: "awaiting_confirmation",
    missingInformation: [],
    supervisorHistory: [],
    replanAttempts: 0,
    toolExecutionIds: [],
    budget: { requestCount: 0, replanAttempts: 0, usageRecords: [] },
    errors: [],
    referenceDateIso: new Date().toISOString(),
    ...overrides,
  };
}

describe("validatePortalProposalCustomer", () => {
  it("passes when portal customer matches proposal", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const result = validatePortalProposalCustomer(
      baseState({
        bookingChannel: "customer_portal",
        portalCustomerId: id,
        proposal: {
          customerId: id,
          serviceId: "s",
          serviceCode: "AC_DIAG",
          quotedPriceCents: 8900,
          address: { line1: "x", city: "Dallas", state: "TX", postalCode: "75201" },
          booked: false,
          awaitingCustomerConfirmation: true,
        },
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("fails when proposal customer differs from portal binding", () => {
    const result = validatePortalProposalCustomer(
      baseState({
        bookingChannel: "customer_portal",
        portalCustomerId: "11111111-1111-4111-8111-111111111111",
        proposal: {
          customerId: "22222222-2222-4222-8222-222222222222",
          serviceId: "s",
          serviceCode: "AC_DIAG",
          quotedPriceCents: 8900,
          address: { line1: "x", city: "Dallas", state: "TX", postalCode: "75201" },
          booked: false,
          awaitingCustomerConfirmation: true,
        },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PORTAL_CUSTOMER_MISMATCH");
  });
});