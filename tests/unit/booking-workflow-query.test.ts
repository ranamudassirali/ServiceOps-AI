import { describe, expect, it } from "vitest";
import {
  pickRestorableOperationsWorkflow,
  pickRestorablePortalWorkflow,
} from "@/lib/workflows/booking-workflow-query";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";

function row(
  id: string,
  status: string,
  state: Partial<BookingWorkflowState>,
): {
  id: string;
  status: string;
  started_at: string;
  state_json: BookingWorkflowState;
} {
  return {
    id,
    status,
    started_at: new Date().toISOString(),
    state_json: {
      runId: id,
      demoSessionId: "sess",
      customerRequest: "x",
      scenarioId: "generic",
      executionMode: "mock",
      stage: "supervision",
      status: status as BookingWorkflowState["status"],
      missingInformation: [],
      supervisorHistory: [],
      replanAttempts: 0,
      toolExecutionIds: [],
      budget: { requestCount: 0, replanAttempts: 0, usageRecords: [] },
      errors: [],
      referenceDateIso: new Date().toISOString(),
      ...state,
    },
  };
}

describe("booking workflow query helpers", () => {
  const cust1 = "11111111-1111-4111-8111-111111111111";
  const cust2 = "22222222-2222-4222-8222-222222222222";

  it("picks in-flight portal workflow for bound customer", () => {
    const rows = [
      row("ops", "awaiting_confirmation", { bookingChannel: "operations" }),
      row("p1", "awaiting_confirmation", {
        bookingChannel: "customer_portal",
        portalCustomerId: cust1,
      }),
    ];
    expect(pickRestorablePortalWorkflow(rows, cust1)?.id).toBe("p1");
    expect(pickRestorablePortalWorkflow(rows, cust2)).toBeNull();
  });

  it("picks operations workflow independently of portal channel", () => {
    const rows = [
      row("p1", "completed", {
        bookingChannel: "customer_portal",
        portalCustomerId: cust1,
      }),
      row("ops", "awaiting_confirmation", { bookingChannel: "operations" }),
    ];
    expect(pickRestorableOperationsWorkflow(rows)?.id).toBe("ops");
  });
});