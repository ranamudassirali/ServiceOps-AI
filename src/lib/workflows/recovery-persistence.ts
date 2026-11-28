import type { DatabaseClient } from "@/lib/db/client";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import { sanitizeToolAuditForStorage } from "@/lib/workflows/tool-audit-sanitize";
import type { RecoveryWorkflowState, RecoveryWorkflowStatus } from "@/lib/workflows/recovery-state";

export async function insertRecoveryWorkflowRun(
  client: DatabaseClient,
  demoSessionId: string,
  state: RecoveryWorkflowState,
  idempotencyKey?: string,
): Promise<string> {
  const { data, error } = await client
    .from("workflow_runs")
    .insert({
      demo_session_id: demoSessionId,
      workflow_type: "recovery",
      status: state.status,
      state_json: state,
      idempotency_key: idempotencyKey ?? null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Failed to create recovery workflow: ${error?.message}`);
  return data.id as string;
}

export async function updateRecoveryWorkflowRun(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
  state: RecoveryWorkflowState,
  status?: RecoveryWorkflowStatus,
): Promise<void> {
  const { error } = await client
    .from("workflow_runs")
    .update({
      status: status ?? state.status,
      state_json: state,
      completed_at: status && !["running", "awaiting_approval"].includes(status)
        ? new Date().toISOString()
        : undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", runId)
    .eq("demo_session_id", demoSessionId);
  if (error) throw new Error(`Failed to update recovery workflow: ${error.message}`);
}

export async function getRecoveryWorkflowRun(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
): Promise<{ id: string; status: string; state_json: RecoveryWorkflowState } | null> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id, status, state_json")
    .eq("id", runId)
    .eq("demo_session_id", demoSessionId)
    .eq("workflow_type", "recovery")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { id: string; status: string; state_json: RecoveryWorkflowState } | null;
}

export { logAgentStep, logToolExecution } from "@/lib/workflows/persistence";

/** Mark abandoned in-flight recovery runs for the same disruption before starting a new analysis. */
export async function supersedeStaleRecoveryWorkflows(
  client: DatabaseClient,
  demoSessionId: string,
  disruptionId: string,
): Promise<number> {
  const { data: rows, error } = await client
    .from("workflow_runs")
    .select("id, state_json")
    .eq("demo_session_id", demoSessionId)
    .eq("workflow_type", "recovery")
    .eq("status", "running");

  if (error) throw new Error(error.message);
  let count = 0;
  for (const row of rows ?? []) {
    const state = row.state_json as RecoveryWorkflowState | null;
    if (state?.disruptionId !== disruptionId) continue;
    const next: RecoveryWorkflowState = {
      ...state,
      status: "failed",
      stage: "superseded",
      failure: {
        category: "SUPERSEDED",
        message: "Superseded by a newer recovery analysis attempt",
      },
    };
    await updateRecoveryWorkflowRun(client, row.id as string, demoSessionId, next, "failed");
    count += 1;
  }
  return count;
}

export async function logRecoveryToolExecution(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  audit: ToolExecutionAudit,
): Promise<void> {
  const { logToolExecution } = await import("@/lib/workflows/persistence");
  await logToolExecution(client, demoSessionId, runId, sanitizeToolAuditForStorage(audit));
}