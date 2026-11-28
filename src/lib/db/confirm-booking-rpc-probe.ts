import type { PostgrestError } from "@supabase/supabase-js";
import type { DatabaseClient } from "@/lib/db/client";

export type ConfirmBookingRpcProbeResult = {
  available: boolean;
  kind: "business_response" | "not_deployed" | "transport" | "unexpected_payload";
  businessCode?: string;
  sanitized: {
    pgCode?: string;
    message: string;
    details?: string;
    hint?: string;
    httpStatus?: number;
  };
};

const FUNCTION_MISSING_PATTERN = /PGRST202|Could not find the function|schema cache|42883/i;

function sanitizeTransportError(error: PostgrestError): ConfirmBookingRpcProbeResult["sanitized"] {
  return {
    pgCode: error.code,
    message: error.message,
    details: error.details ?? undefined,
    hint: error.hint ?? undefined,
  };
}

/**
 * Safe availability probe — uses short idempotency key so RPC returns INVALID_INPUT
 * without touching workflow rows. Any JSON business `code` means PostgREST reached the function.
 */
export async function probeConfirmWorkflowBookingRpc(
  client: DatabaseClient,
): Promise<ConfirmBookingRpcProbeResult> {
  const { data, error, status } = await client.rpc("confirm_workflow_booking", {
    p_demo_session_id: "00000000-0000-0000-0000-000000000001",
    p_workflow_run_id: "00000000-0000-0000-0000-000000000002",
    p_idempotency_key: "short",
    p_customer_confirmed: false,
    p_decline: false,
  });

  if (error) {
    const sanitized = { ...sanitizeTransportError(error), httpStatus: status };
    const blob = `${error.message} ${error.details ?? ""} ${error.code ?? ""}`;
    if (FUNCTION_MISSING_PATTERN.test(blob)) {
      return { available: false, kind: "not_deployed", sanitized };
    }
    return { available: false, kind: "transport", sanitized };
  }

  const payload = typeof data === "string" ? (JSON.parse(data) as Record<string, unknown>) : data;
  if (payload && typeof payload === "object" && "code" in payload) {
    const businessCode = String((payload as Record<string, unknown>).code);
    return {
      available: true,
      kind: "business_response",
      businessCode,
      sanitized: { message: `RPC business response: ${businessCode}` },
    };
  }

  return {
    available: false,
    kind: "unexpected_payload",
    sanitized: { message: "RPC returned no recognizable JSON business payload" },
  };
}