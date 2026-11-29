import type { BookingWorkflowState } from "@/lib/workflows/booking-state";

export class CustomerPortalAccessError extends Error {
  readonly code = "CUSTOMER_ACCESS_DENIED" as const;

  constructor(message = "This booking does not belong to your selected demo customer profile.") {
    super(message);
    this.name = "CustomerPortalAccessError";
  }
}

/** Customer-facing API routes only — not used for Operations Console endpoints. */
export function assertCustomerPortalWorkflowAccess(
  state: BookingWorkflowState,
  portalCustomerId: string,
): void {
  if (state.bookingChannel !== "customer_portal") {
    throw new CustomerPortalAccessError("This workflow is not available in the customer portal.");
  }

  if (!state.portalCustomerId || state.portalCustomerId !== portalCustomerId) {
    throw new CustomerPortalAccessError();
  }

  if (state.proposal?.customerId && state.proposal.customerId !== portalCustomerId) {
    throw new CustomerPortalAccessError();
  }
}