import type { DatabaseClient } from "@/lib/db/client";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import type { DuplicateBookingCheck } from "@/lib/workflows/duplicate-booking";
import { logAgentStep, updateWorkflowRun } from "@/lib/workflows/persistence";

export function buildDuplicateCustomerMessage(dup: DuplicateBookingCheck): string {
  return (
    dup.message ??
    "An active appointment for this service, customer, and location overlaps this time window."
  );
}

export async function terminateBookingBusinessError(params: {
  client: DatabaseClient;
  demoSessionId: string;
  runId: string;
  state: BookingWorkflowState;
  stepOrder: number;
  code: string;
  customerMessage: string;
  existingAppointmentId?: string;
  supervisorAiSummary?: string;
}): Promise<{ runId: string; status: "failed"; state: BookingWorkflowState }> {
  const next: BookingWorkflowState = {
    ...params.state,
    status: "failed",
    customerFacingResponse: params.customerMessage,
    businessError: {
      code: params.code,
      message: params.customerMessage,
      existingAppointmentId: params.existingAppointmentId,
    },
    errors: [
      ...params.state.errors,
      {
        code: params.code,
        message: params.customerMessage,
        at: new Date().toISOString(),
      },
    ],
  };

  await logAgentStep(
    params.client,
    params.demoSessionId,
    params.runId,
    params.stepOrder,
    "orchestrator",
    "deterministic_validation",
    `Deterministic validation rejected proposal: ${params.code}`,
    {
      code: params.code,
      customerMessage: params.customerMessage,
      existingAppointmentId: params.existingAppointmentId,
      supervisorAiDecision: params.state.supervisor?.decision,
      supervisorAiSummary: params.supervisorAiSummary ?? params.state.supervisor?.summary,
      gate: "rejected",
    },
  );

  await updateWorkflowRun(params.client, params.runId, params.demoSessionId, next, "failed", "leased");
  return { runId: params.runId, status: "failed", state: next };
}

export function isTerminalDuplicateFinding(state: BookingWorkflowState): boolean {
  const last = state.supervisor?.findings?.[0]?.code;
  return last === "DUPLICATE_BOOKING" || last === "DUPLICATE_CUSTOMER_APPOINTMENT";
}

export async function logDeterministicValidationRejection(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  stepOrder: number,
  state: BookingWorkflowState,
  code: string,
  summary: string,
  details?: Record<string, unknown>,
): Promise<void> {
  await logAgentStep(
    client,
    demoSessionId,
    runId,
    stepOrder,
    "orchestrator",
    "deterministic_validation",
    summary,
    {
      code,
      gate: "rejected",
      supervisorAiDecision: state.supervisor?.decision,
      supervisorAiSummary: state.supervisor?.summary,
      ...details,
    },
  );
}