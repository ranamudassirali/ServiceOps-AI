import type { DatabaseClient } from "@/lib/db/client";
import type { SessionScope } from "@/lib/db/scope";
import { invokeConfirmWorkflowBooking } from "@/lib/db/booking-rpc";
import type { ToolContext } from "@/lib/tools/context";
import { validateBooking } from "@/lib/tools/scheduling";
import {
  DUPLICATE_VALIDATION_UNAVAILABLE_CODE,
  findDuplicateCustomerServiceBooking,
} from "@/lib/workflows/duplicate-booking";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import { getWorkflowRun, logAgentStep, logToolExecution, updateWorkflowRun } from "@/lib/workflows/persistence";

export type ConfirmBookingInput = {
  customerConfirmed: boolean;
  idempotencyKey: string;
  decline?: boolean;
};

export type ConfirmBookingResult =
  | {
      ok: true;
      runId: string;
      status: "completed" | "cancelled";
      appointmentId?: string;
      serviceRequestId?: string | null;
      notificationId?: string;
      message: string;
      replayed?: boolean;
    }
  | {
      ok: false;
      runId: string;
      status: string;
      code: string;
      message: string;
      requiresReconfirmation?: boolean;
    };

export async function runBookingConfirmation(
  client: DatabaseClient,
  scope: SessionScope,
  runId: string,
  input: ConfirmBookingInput,
): Promise<ConfirmBookingResult> {
  const row = await getWorkflowRun(client, runId, scope.demoSessionId);
  if (!row) {
    return { ok: false, runId, status: "not_found", code: "NOT_FOUND", message: "Workflow not found" };
  }

  const state = row.state_json as BookingWorkflowState;
  const toolCtx: ToolContext = {
    client,
    demoSessionId: scope.demoSessionId,
    sessionToken: scope.sessionToken,
  };

  if (input.decline) {
    const rpc = await invokeConfirmWorkflowBooking(client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: runId,
      idempotencyKey: input.idempotencyKey,
      customerConfirmed: false,
      decline: true,
    });
    if (!rpc.ok) {
      return { ok: false, runId, status: row.status, code: rpc.code, message: rpc.message };
    }
    const next: BookingWorkflowState = {
      ...state,
      status: "cancelled",
      stage: "finalizing",
      customerFacingResponse: "Proposal declined — no appointment created.",
    };
    await updateWorkflowRun(client, runId, scope.demoSessionId, next, "cancelled", "unleased");
    await logAgentStep(client, scope.demoSessionId, runId, 900, "customer", "confirmation", "Customer declined proposal.", {
      decline: true,
    });
    return { ok: true, runId, status: "cancelled", message: "Proposal declined — no appointment created." };
  }

  if (!input.customerConfirmed) {
    return {
      ok: false,
      runId,
      status: row.status,
      code: "CONFIRMATION_REQUIRED",
      message: "Explicit customer confirmation is required.",
    };
  }

  if (row.status === "completed" && state.booking?.appointmentId) {
    return {
      ok: true,
      runId,
      status: "completed",
      appointmentId: state.booking.appointmentId,
      serviceRequestId: state.booking.serviceRequestId,
      notificationId: state.booking.notificationId,
      message: "Booking already completed.",
      replayed: true,
    };
  }

  if (row.status === "escalated" || state.status === "escalated") {
    return { ok: false, runId, status: row.status, code: "UNSAFE_WORKFLOW", message: "Escalated workflows cannot be booked." };
  }

  if (row.status !== "awaiting_confirmation") {
    return {
      ok: false,
      runId,
      status: row.status,
      code: "INVALID_STATE",
      message: `Workflow status ${row.status} does not allow confirmation.`,
    };
  }

  if (!state.proposal || state.supervisor?.decision !== "accept") {
    return {
      ok: false,
      runId,
      status: row.status,
      code: "STALE_PROPOSAL",
      message: "No supervisor-approved proposal is available.",
      requiresReconfirmation: true,
    };
  }

  const p = state.proposal;
  if (!p.technicianId || !p.slotStart || !p.slotEnd) {
    return {
      ok: false,
      runId,
      status: row.status,
      code: "STALE_PROPOSAL",
      message: "Proposal is incomplete.",
      requiresReconfirmation: true,
    };
  }

  await logAgentStep(client, scope.demoSessionId, runId, 900, "customer", "confirmation", "Customer explicitly confirmed proposal.", {
    idempotencyKey: input.idempotencyKey,
    customerConfirmed: true,
  });

  const duplicate = await findDuplicateCustomerServiceBooking(toolCtx, {
    customerId: p.customerId,
    serviceId: p.serviceId,
    address: p.address,
    slotStart: p.slotStart,
    slotEnd: p.slotEnd,
  });
  if (duplicate.status === "unavailable") {
    return {
      ok: false,
      runId,
      status: row.status,
      code: DUPLICATE_VALIDATION_UNAVAILABLE_CODE,
      message: duplicate.message,
      requiresReconfirmation: true,
    };
  }
  if (duplicate.status === "duplicate") {
    return {
      ok: false,
      runId,
      status: row.status,
      code: "DUPLICATE_CUSTOMER_APPOINTMENT",
      message: duplicate.message,
      requiresReconfirmation: true,
    };
  }

  const validationStart = Date.now();
  const validation = await validateBooking(toolCtx, {
    customerId: p.customerId,
    serviceId: p.serviceId,
    technicianId: p.technicianId,
    slotStart: p.slotStart,
    slotEnd: p.slotEnd,
    quotedPriceCents: p.quotedPriceCents,
    address: p.address,
    customerConfirmed: true,
  });

  await logToolExecution(client, scope.demoSessionId, runId, {
    toolName: "validateBooking",
    success: validation.ok && validation.data.valid,
    durationMs: Date.now() - validationStart,
    inputHash: `confirm-${input.idempotencyKey}`,
    inputJson: { phase: "booking_confirmation", customerConfirmed: true },
    resultJson: validation.ok ? validation.data : validation.errors,
    errorCode:
      validation.ok && !validation.data.valid ? validation.data.errors[0]?.code : validation.ok ? undefined : validation.errors[0]?.code,
    invokedBy: "orchestrator",
    phase: "booking_confirmation",
  });

  if (!validation.ok) {
    return {
      ok: false,
      runId,
      status: row.status,
      code: validation.errors[0]?.code ?? "VALIDATION_FAILED",
      message: validation.errors[0]?.message ?? "Final validation failed.",
      requiresReconfirmation: true,
    };
  }

  if (!validation.data.valid) {
    const err = validation.data.errors.find((e) => e.code !== "CONFIRMATION_REQUIRED") ?? validation.data.errors[0];
    return {
      ok: false,
      runId,
      status: row.status,
      code: err?.code ?? "VALIDATION_FAILED",
      message: err?.message ?? "Final validation failed.",
      requiresReconfirmation: ["SCHEDULE_CONFLICT", "PRICE_MISMATCH", "TECH_INACTIVE", "OUTSIDE_SHIFT"].includes(
        err?.code ?? "",
      ),
    };
  }

  const rpcStart = Date.now();
  const rpc = await invokeConfirmWorkflowBooking(client, {
    demoSessionId: scope.demoSessionId,
    workflowRunId: runId,
    idempotencyKey: input.idempotencyKey,
    customerConfirmed: true,
    decline: false,
  });

  await logToolExecution(client, scope.demoSessionId, runId, {
    toolName: "createBooking",
    success: rpc.ok,
    durationMs: Date.now() - rpcStart,
    inputHash: `rpc-${input.idempotencyKey}`,
    inputJson: { rpc: "confirm_workflow_booking", workflowRunId: runId },
    resultJson: rpc,
    errorCode: rpc.ok ? undefined : rpc.code,
    invokedBy: "orchestrator",
    phase: "booking_confirmation",
  });

  if (!rpc.ok) {
    await logAgentStep(client, scope.demoSessionId, runId, 901, "orchestrator", "booking_confirmation", "Transactional booking rolled back or rejected.", {
      code: rpc.code,
      message: rpc.message,
    });
    return {
      ok: false,
      runId,
      status: row.status,
      code: rpc.code,
      message: rpc.message,
      requiresReconfirmation: ["SCHEDULE_CONFLICT", "PRICE_MISMATCH", "STALE_PROPOSAL", "PROPOSAL_TAMPERED"].includes(
        rpc.code,
      ),
    };
  }

  const refreshed = await getWorkflowRun(client, runId, scope.demoSessionId);
  const nextState = (refreshed?.state_json ?? state) as BookingWorkflowState;
  nextState.status = "completed";
  nextState.stage = "finalizing";
  if (rpc.appointmentId) {
    nextState.booking = {
      appointmentId: rpc.appointmentId,
      serviceRequestId: rpc.serviceRequestId ?? undefined,
      approvalId: rpc.approvalId,
      notificationId: rpc.notificationId,
      confirmedAt: new Date().toISOString(),
      idempotencyKey: input.idempotencyKey,
    };
    if (nextState.proposal) {
      nextState.proposal = {
        ...nextState.proposal,
        booked: true,
        awaitingCustomerConfirmation: false,
        appointmentId: rpc.appointmentId,
      };
    }
  }

  await updateWorkflowRun(client, runId, scope.demoSessionId, nextState, "completed", "unleased");

  await logAgentStep(client, scope.demoSessionId, runId, 902, "orchestrator", "booking_confirmation", "Transactional booking committed; notification queued (simulated).", {
    appointmentId: rpc.appointmentId,
    notificationId: rpc.notificationId,
    code: rpc.code,
  });

  return {
    ok: true,
    runId,
    status: "completed",
    appointmentId: rpc.appointmentId,
    serviceRequestId: rpc.serviceRequestId,
    notificationId: rpc.notificationId,
    message: "Appointment booked successfully.",
    replayed: rpc.code === "ALREADY_BOOKED",
  };
}