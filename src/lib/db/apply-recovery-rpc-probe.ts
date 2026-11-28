import type { DatabaseClient } from "@/lib/db/client";

export type ApplyRecoveryRpcProbeResult = {
  available: boolean;
  kind: "business_response" | "not_deployed" | "transport" | "unexpected_payload";
  businessCode?: string;
  sanitized: { pgCode?: string; message: string; details?: string };
};

const FUNCTION_MISSING_PATTERN = /PGRST202|Could not find the function|schema cache|42883/i;

export async function probeApplyRecoveryPlanTransactionalRpc(
  client: DatabaseClient,
): Promise<ApplyRecoveryRpcProbeResult> {
  const { data, error } = await client.rpc("apply_recovery_plan_transactional", {
    p_demo_session_id: "00000000-0000-0000-0000-000000000001",
    p_workflow_run_id: "00000000-0000-0000-0000-000000000002",
    p_recovery_plan_id: "00000000-0000-0000-0000-000000000003",
    p_approval_id: "00000000-0000-0000-0000-000000000004",
    p_idempotency_key: "short",
    p_plan_version: 1,
  });

  if (error) {
    const sanitized = { pgCode: error.code, message: error.message, details: error.details ?? undefined };
    const blob = `${error.message} ${error.details ?? ""} ${error.code ?? ""}`;
    if (FUNCTION_MISSING_PATTERN.test(blob)) {
      return { available: false, kind: "not_deployed", sanitized };
    }
    return { available: false, kind: "transport", sanitized };
  }

  const payload = typeof data === "string" ? (JSON.parse(data) as Record<string, unknown>) : data;
  if (payload && typeof payload === "object" && "code" in payload) {
    return {
      available: true,
      kind: "business_response",
      businessCode: String((payload as Record<string, unknown>).code),
      sanitized: { message: `RPC business response: ${String((payload as Record<string, unknown>).code)}` },
    };
  }

  return { available: false, kind: "unexpected_payload", sanitized: { message: "Unexpected RPC payload" } };
}