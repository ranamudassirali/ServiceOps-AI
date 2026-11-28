import type { DatabaseClient } from "@/lib/db/client";

export type ApplyRecoveryRpcResult =
  | {
      ok: true;
      code: "RECOVERY_APPLIED" | "ALREADY_APPLIED";
      applied?: number;
      unresolved?: number;
      notifications?: number;
      workflowStatus?: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

export async function invokeApplyRecoveryPlanTransactional(
  client: DatabaseClient,
  params: {
    demoSessionId: string;
    workflowRunId: string;
    recoveryPlanId: string;
    approvalId: string;
    idempotencyKey: string;
    planVersion: number;
  },
): Promise<ApplyRecoveryRpcResult> {
  const { data, error } = await client.rpc("apply_recovery_plan_transactional", {
    p_demo_session_id: params.demoSessionId,
    p_workflow_run_id: params.workflowRunId,
    p_recovery_plan_id: params.recoveryPlanId,
    p_approval_id: params.approvalId,
    p_idempotency_key: params.idempotencyKey,
    p_plan_version: params.planVersion,
  });

  if (error) {
    const blob = `${error.message} ${error.details ?? ""} ${error.code ?? ""}`;
    const notDeployed =
      error.code === "PGRST202" || /Could not find the function|schema cache/i.test(blob);
    if (notDeployed) {
      return {
        ok: false,
        code: "RPC_NOT_DEPLOYED",
        message:
          "apply_recovery_plan_transactional RPC is not applied. Run migrations 20251128100006 and 20251128100007",
      };
    }
    return { ok: false, code: "RPC_ERROR", message: error.message };
  }

  const payload = (
    typeof data === "string" ? (JSON.parse(data) as Record<string, unknown>) : data
  ) as Record<string, unknown>;

  if (payload.ok === true) {
    return {
      ok: true,
      code: String(payload.code ?? "RECOVERY_APPLIED") as "RECOVERY_APPLIED" | "ALREADY_APPLIED",
      applied: payload.applied as number | undefined,
      unresolved: payload.unresolved as number | undefined,
      notifications: payload.notifications as number | undefined,
      workflowStatus: String(payload.workflowStatus ?? "completed"),
    };
  }

  return {
    ok: false,
    code: String(payload.code ?? "UNKNOWN"),
    message: String(payload.message ?? "Recovery execution failed"),
  };
}