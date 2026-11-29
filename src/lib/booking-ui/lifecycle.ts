/** UI phase derived from persisted workflow status — not a separate source of truth. */

export type BookingUiPhase =
  | "idle"
  | "processing"
  | "awaiting_clarification"
  | "awaiting_confirmation"
  | "completed"
  | "declined"
  | "escalated"
  | "failed";

type WorkflowSnapshot = {
  status?: string;
  escalated?: boolean;
};

type ConfirmSnapshot = {
  ok?: boolean;
  status?: string;
};

export function deriveBookingUiPhase(
  workflow: WorkflowSnapshot | null,
  confirm: ConfirmSnapshot | null,
  processing: boolean,
): BookingUiPhase {
  if (processing) return "processing";
  if (!workflow?.status) return "idle";

  if (confirm?.ok && (confirm.status === "completed" || confirm.status === undefined)) {
    return "completed";
  }
  if (confirm?.ok && confirm.status === "cancelled") {
    return "declined";
  }

  const status = workflow.status;
  if (workflow.escalated || status === "escalated") return "escalated";
  if (status === "cancelled") return "declined";
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  if (status === "awaiting_clarification") return "awaiting_clarification";
  if (status === "awaiting_confirmation") return "awaiting_confirmation";
  if (status === "running") return "processing";
  return "idle";
}

export function isBookingFormLocked(phase: BookingUiPhase): boolean {
  return (
    phase === "processing" ||
    phase === "awaiting_clarification" ||
    phase === "awaiting_confirmation" ||
    phase === "completed" ||
    phase === "escalated"
  );
}

export function canSubmitNewRequest(phase: BookingUiPhase, hasCustomer: boolean, hasRequest: boolean): boolean {
  if (phase !== "idle" && phase !== "declined" && phase !== "failed") return false;
  return hasCustomer && hasRequest;
}

export function canRunBookingPreparation(
  phase: BookingUiPhase,
  sessionReady: boolean,
  hasRequest: boolean,
): boolean {
  if (!sessionReady) return false;
  if (!hasRequest) return false;
  if (phase !== "idle" && phase !== "declined" && phase !== "failed") return false;
  return true;
}