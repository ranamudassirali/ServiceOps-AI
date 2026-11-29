import type { BookingWorkflowState, ServiceProposal } from "@/lib/workflows/booking-state";
import type { WorkflowRunRecord } from "@/lib/workflows/workflow-run-read";

export type CustomerPortalProposal = Pick<
  ServiceProposal,
  | "serviceCode"
  | "serviceName"
  | "quotedPriceCents"
  | "technicianName"
  | "slotStart"
  | "slotEnd"
  | "address"
  | "booked"
  | "awaitingCustomerConfirmation"
  | "appointmentId"
> & {
  customerFirstName?: string;
};

export type CustomerPortalWorkflowPayload = {
  runId: string;
  status: string;
  customerFacingResponse?: string;
  clarificationQuestion?: string;
  proposal?: CustomerPortalProposal;
  escalated: boolean;
  simulated: boolean;
  /** America/Chicago — informational for UI */
  appointmentTimezone: "America/Chicago";
};

function firstName(fullName?: string): string | undefined {
  if (!fullName) return undefined;
  return fullName.split(/\s+/)[0];
}

export function buildCustomerPortalWorkflowPayload(run: WorkflowRunRecord): CustomerPortalWorkflowPayload {
  const state = run.state_json as BookingWorkflowState;
  const proposal = state.proposal;

  const customerFirstName = firstName(proposal?.customerName);

  let portalProposal: CustomerPortalProposal | undefined;
  if (proposal) {
    portalProposal = {
      serviceCode: proposal.serviceCode,
      serviceName: proposal.serviceName,
      quotedPriceCents: proposal.quotedPriceCents,
      technicianName: proposal.technicianName,
      slotStart: proposal.slotStart,
      slotEnd: proposal.slotEnd,
      address: proposal.address,
      booked: proposal.booked,
      awaitingCustomerConfirmation: proposal.awaitingCustomerConfirmation,
      appointmentId: proposal.appointmentId,
      customerFirstName,
    };
  }

  return {
    runId: run.id,
    status: run.status,
    customerFacingResponse: state.customerFacingResponse,
    clarificationQuestion: state.clarificationQuestion,
    proposal: portalProposal,
    escalated: run.status === "escalated" || state.status === "escalated",
    simulated: state.executionMode === "mock",
    appointmentTimezone: "America/Chicago",
  };
}