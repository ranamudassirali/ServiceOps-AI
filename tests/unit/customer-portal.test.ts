import { describe, expect, it } from "vitest";
import { augmentCustomerRequestWithDemoProfile } from "@/lib/customer/request-augment";
import { buildCustomerPortalWorkflowPayload } from "@/lib/customer/portal-payload";
import { assertCustomerPortalWorkflowAccess, CustomerPortalAccessError } from "@/lib/customer/workflow-access";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import type { WorkflowRunRecord } from "@/lib/workflows/workflow-run-read";
import type { CustomerRow } from "@/types/database";

const demoCustomer: CustomerRow = {
  id: "11111111-1111-4111-8111-111111111111",
  demo_session_id: "sess",
  external_ref: "CUST-001",
  full_name: "Demo Customer 1",
  email: "customer1@demo-texascomfort.example",
  phone: "+1-555-2001",
  address_line1: "101 Main Street",
  address_line2: null,
  city: "Dallas",
  state: "TX",
  postal_code: "75201",
  latitude: 32.78,
  longitude: -96.8,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe("customer portal helpers", () => {
  it("augments customer request with demo profile context", () => {
    const merged = augmentCustomerRequestWithDemoProfile(demoCustomer, "AC not cooling upstairs.");
    expect(merged).toContain(demoCustomer.email);
    expect(merged).toContain("AC not cooling upstairs.");
    expect(merged).toContain("101 Main Street");
  });

  it("strips internal fields from portal workflow payload", () => {
    const state: BookingWorkflowState = {
      runId: "run",
      demoSessionId: "sess",
      customerRequest: "test",
      scenarioId: "ac_booking",
      executionMode: "mock",
      stage: "supervision",
      status: "awaiting_confirmation",
      missingInformation: [],
      supervisorHistory: [],
      replanAttempts: 0,
      toolExecutionIds: [],
      budget: { requestCount: 1, replanAttempts: 0, usageRecords: [] },
      errors: [],
      referenceDateIso: new Date().toISOString(),
      supervisor: {
        decision: "accept",
        summary: "internal only",
        findings: [],
        conflicts: [],
        requiredCorrections: [],
      },
      proposal: {
        customerId: demoCustomer.id,
        customerName: demoCustomer.full_name,
        serviceId: "svc",
        serviceCode: "AC_DIAG",
        serviceName: "AC diagnostic visit",
        quotedPriceCents: 8900,
        technicianName: "Jordan Ellis",
        slotStart: "2026-12-01T14:00:00.000Z",
        slotEnd: "2026-12-01T15:00:00.000Z",
        address: { line1: "101 Main", city: "Dallas", state: "TX", postalCode: "75201" },
        booked: false,
        awaitingCustomerConfirmation: true,
      },
    };

    const run: WorkflowRunRecord = {
      id: "run",
      workflow_type: "booking",
      status: "awaiting_confirmation",
      state_json: state,
      started_at: new Date().toISOString(),
    };

    const payload = buildCustomerPortalWorkflowPayload(run);
    expect(payload.proposal?.serviceCode).toBe("AC_DIAG");
    expect(payload.proposal?.quotedPriceCents).toBe(8900);
    expect((payload as Record<string, unknown>).supervisor).toBeUndefined();
    expect((payload as Record<string, unknown>).usage).toBeUndefined();
  });

  it("rejects cross-customer workflow access when portal cookie is set", () => {
    const state: BookingWorkflowState = {
      runId: "run",
      demoSessionId: "sess",
      customerRequest: "x",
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
      bookingChannel: "customer_portal",
      portalCustomerId: "22222222-2222-4222-8222-222222222222",
      proposal: {
        customerId: "22222222-2222-4222-8222-222222222222",
        serviceId: "svc",
        serviceCode: "AC_DIAG",
        quotedPriceCents: 8900,
        address: { line1: "x", city: "Dallas", state: "TX", postalCode: "75201" },
        booked: false,
        awaitingCustomerConfirmation: true,
      },
    };

    expect(() =>
      assertCustomerPortalWorkflowAccess(state, "11111111-1111-4111-8111-111111111111"),
    ).toThrow(CustomerPortalAccessError);

    expect(() =>
      assertCustomerPortalWorkflowAccess(
        { ...state, bookingChannel: "operations", portalCustomerId: undefined },
        "11111111-1111-4111-8111-111111111111",
      ),
    ).toThrow(CustomerPortalAccessError);
  });
});