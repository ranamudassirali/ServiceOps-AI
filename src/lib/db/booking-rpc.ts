import type { DatabaseClient } from "@/lib/db/client";

export type ConfirmBookingRpcResult =
  | {
      ok: true;
      code: "BOOKED" | "ALREADY_BOOKED" | "DECLINED";
      appointmentId?: string;
      serviceRequestId?: string | null;
      approvalId?: string;
      notificationId?: string;
      workflowStatus: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
      expectedPriceCents?: number;
      quotedPriceCents?: number;
    };

export async function invokeConfirmWorkflowBooking(
  client: DatabaseClient,
  params: {
    demoSessionId: string;
    workflowRunId: string;
    idempotencyKey: string;
    customerConfirmed: boolean;
    decline?: boolean;
  },
): Promise<ConfirmBookingRpcResult> {
  const { data, error } = await client.rpc("confirm_workflow_booking", {
    p_demo_session_id: params.demoSessionId,
    p_workflow_run_id: params.workflowRunId,
    p_idempotency_key: params.idempotencyKey,
    p_customer_confirmed: params.customerConfirmed,
    p_decline: params.decline ?? false,
  });

  if (error) {
    const blob = `${error.message} ${error.details ?? ""} ${error.code ?? ""}`;
    const notDeployed =
      error.code === "PGRST202" || /Could not find the function|schema cache/i.test(blob);
    if (notDeployed) {
      return {
        ok: false,
        code: "RPC_NOT_DEPLOYED",
        message: "confirm_workflow_booking RPC is not applied. Run migration 20251127100004_phase4_transactional_booking.sql",
      };
    }
    return {
      ok: false,
      code: "RPC_ERROR",
      message: error.message,
    };
  }

  const payload = (
    typeof data === "string" ? (JSON.parse(data) as Record<string, unknown>) : data
  ) as Record<string, unknown>;
  if (payload.ok === true) {
    return {
      ok: true,
      code: String(payload.code ?? "BOOKED") as "BOOKED" | "ALREADY_BOOKED" | "DECLINED",
      appointmentId: payload.appointmentId as string | undefined,
      serviceRequestId: payload.serviceRequestId as string | null | undefined,
      approvalId: payload.approvalId as string | undefined,
      notificationId: payload.notificationId as string | undefined,
      workflowStatus: String(payload.workflowStatus ?? "completed"),
    } as ConfirmBookingRpcResult;
  }

  return {
    ok: false,
    code: String(payload.code ?? "UNKNOWN"),
    message: String(payload.message ?? "Booking confirmation failed"),
    expectedPriceCents: payload.expectedPriceCents as number | undefined,
    quotedPriceCents: payload.quotedPriceCents as number | undefined,
  };
}