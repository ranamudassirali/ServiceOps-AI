import type { BookingWorkflowState } from "@/lib/workflows/booking-state";

export type PortalProposalGuardResult =
  | { ok: true }
  | { ok: false; code: "PORTAL_CUSTOMER_MISMATCH"; message: string };

/** Ensures supervisor-approved proposal matches the server-bound portal customer identity. */
export function validatePortalProposalCustomer(
  state: BookingWorkflowState,
): PortalProposalGuardResult {
  const boundId = state.portalCustomerId;
  if (!boundId || state.bookingChannel !== "customer_portal") {
    return { ok: true };
  }
  const proposalId = state.proposal?.customerId;
  if (!proposalId) {
    return { ok: true };
  }
  if (proposalId !== boundId) {
    return {
      ok: false,
      code: "PORTAL_CUSTOMER_MISMATCH",
      message:
        "The generated proposal did not match your selected demo customer profile. Try again or contact support in a live system.",
    };
  }
  return { ok: true };
}