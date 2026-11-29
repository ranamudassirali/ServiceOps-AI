import type { StartBookingResult } from "@/lib/workflows/booking-preparation";

export function jsonFromBookingWorkflowResult(result: StartBookingResult, includeInternal = true) {
  const base = {
    runId: result.runId,
    status: result.status,
    executionMode: result.state.executionMode,
    customerFacingResponse: result.state.customerFacingResponse,
    clarificationQuestion: result.state.clarificationQuestion,
    proposal: result.state.proposal,
    escalated: result.state.status === "escalated",
    simulated: result.state.executionMode === "mock",
    businessError: result.state.businessError,
  };

  if (!includeInternal) {
    return base;
  }

  return {
    ...base,
    supervisor: result.state.supervisor,
  };
}