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

export type RecoveryWorkflowPersistenceMode = "leased" | "unleased";

export function stripExecutionLeaseFromRecoveryState(state: RecoveryWorkflowState): RecoveryWorkflowState {
  const { executionLease: _executionLeaseOmitted, ...rest } = state;
  return rest as RecoveryWorkflowState;
}

export async function updateRecoveryWorkflowRun(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
  state: RecoveryWorkflowState,
  status?: RecoveryWorkflowStatus,
  persistenceMode?: RecoveryWorkflowPersistenceMode,
): Promise<void> {
  const mode: RecoveryWorkflowPersistenceMode = persistenceMode ?? "unleased";
  const resolvedStatus = status ?? state.status;

  const rpcMissing = (message: string | undefined) =>
    Boolean(message?.includes("Could not find the function"));

  if (mode === "leased") {
    const lease = state.executionLease;
    if (!lease?.ownerToken || lease.fencingGeneration == null || lease.fencingGeneration < 1) {
      throw new Error("LEASE_REQUIRED: leased recovery persistence requires executionLease identity");
    }
    const { data, error } = await client.rpc("persist_workflow_run_state", {
      p_demo_session_id: demoSessionId,
      p_workflow_run_id: runId,
      p_state_json: state,
      p_status: resolvedStatus,
      p_persistence_mode: "leased",
      p_owner_token: lease.ownerToken,
      p_fencing_generation: lease.fencingGeneration,
    });
    if (error) {
      if (rpcMissing(error.message)) {
        throw new Error("MIGRATION_000015_REQUIRED: atomic leased persistence unavailable");
      }
      throw new Error(`Failed to persist recovery workflow: ${error.message}`);
    }
    const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean; code?: string };
    if (!payload?.ok) {
      throw new Error(`Recovery persistence rejected: ${payload.code ?? "PERSIST_REJECTED"}`);
    }
    return;
  }

  const { data, error } = await client.rpc("persist_workflow_run_state", {
    p_demo_session_id: demoSessionId,
    p_workflow_run_id: runId,
    p_state_json: state,
    p_status: resolvedStatus,
    p_persistence_mode: "unleased",
    p_owner_token: null,
    p_fencing_generation: null,
  });
  if (error && rpcMissing(error.message)) {
    const { error: updErr } = await client
      .from("workflow_runs")
      .update({
        status: resolvedStatus,
        state_json: state,
        completed_at: resolvedStatus && !["running", "awaiting_approval"].includes(resolvedStatus)
          ? new Date().toISOString()
          : undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("demo_session_id", demoSessionId);
    if (updErr) throw new Error(`Failed to update recovery workflow: ${updErr.message}`);
    return;
  }
  if (error) throw new Error(`Failed to persist recovery workflow (unleased): ${error.message}`);
  const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean; code?: string };
  if (!payload?.ok) {
    throw new Error(`Unleased recovery persistence rejected: ${payload.code ?? "PERSIST_REJECTED"}`);
  }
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
  actorWorkflowRunId: string,
  actorOwnerToken: string,
): Promise<number> {
  const { data, error } = await client.rpc("supersede_stale_recovery_workflows", {
    p_demo_session_id: demoSessionId,
    p_disruption_id: disruptionId,
    p_actor_workflow_run_id: actorWorkflowRunId,
    p_actor_owner_token: actorOwnerToken,
  });
  if (error?.message?.includes("Could not find the function")) {
    const { data: rows, error: listErr } = await client
      .from("workflow_runs")
      .select("id, state_json")
      .eq("demo_session_id", demoSessionId)
      .eq("workflow_type", "recovery")
      .eq("status", "running");
    if (listErr) throw new Error(listErr.message);
    let count = 0;
    for (const row of rows ?? []) {
      const rowState = row.state_json as RecoveryWorkflowState | null;
      if (rowState?.disruptionId !== disruptionId) continue;
      if (row.id === actorWorkflowRunId) continue;
      const next: RecoveryWorkflowState = {
        ...rowState,
        status: "failed",
        stage: "superseded",
        failure: {
          category: "SUPERSEDED",
          message: "Superseded by a newer recovery analysis attempt",
        },
      };
      await updateRecoveryWorkflowRun(client, row.id as string, demoSessionId, next, "failed", "unleased");
      count += 1;
    }
    return count;
  }
  if (error) throw new Error(error.message);

  const payload = (typeof data === "string" ? JSON.parse(data) : data) as {
    ok?: boolean;
    code?: string;
    count?: number;
  };
  if (!payload.ok) {
    if (payload.code === "LEASE_OWNER_MISMATCH") {
      throw new Error("DISRUPTION_ANALYSIS_IN_PROGRESS");
    }
    throw new Error(`Supersede failed: ${payload.code ?? "UNKNOWN"}`);
  }
  return payload.count ?? 0;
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