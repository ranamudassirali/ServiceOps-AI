import type { DatabaseClient } from "@/lib/db/client";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import { sanitizeToolAuditForStorage } from "@/lib/workflows/tool-audit-sanitize";
import type { BookingWorkflowState, BookingWorkflowStatus } from "@/lib/workflows/booking-state";

export async function insertWorkflowRun(
  client: DatabaseClient,
  demoSessionId: string,
  state: BookingWorkflowState,
  idempotencyKey?: string,
): Promise<string> {
  const { data, error } = await client
    .from("workflow_runs")
    .insert({
      demo_session_id: demoSessionId,
      workflow_type: "booking",
      status: state.status,
      state_json: state,
      idempotency_key: idempotencyKey ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`Failed to create workflow run: ${error?.message ?? "unknown"}`);
  }
  return data.id;
}

export async function updateWorkflowRun(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
  state: BookingWorkflowState,
  status?: BookingWorkflowStatus,
): Promise<void> {
  const { error } = await client
    .from("workflow_runs")
    .update({
      status: status ?? state.status,
      state_json: state,
      completed_at:
        status && !["running", "awaiting_clarification"].includes(status)
          ? new Date().toISOString()
          : undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", runId)
    .eq("demo_session_id", demoSessionId);

  if (error) {
    throw new Error(`Failed to update workflow run: ${error.message}`);
  }
}

export async function getWorkflowRun(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
): Promise<{ id: string; status: string; state_json: BookingWorkflowState; started_at: string } | null> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id, status, state_json, started_at")
    .eq("id", runId)
    .eq("demo_session_id", demoSessionId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load workflow run: ${error.message}`);
  }
  return data as { id: string; status: string; state_json: BookingWorkflowState; started_at: string } | null;
}

export async function findActiveWorkflowRun(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id")
    .eq("demo_session_id", demoSessionId)
    .eq("workflow_type", "booking")
    .eq("status", "running")
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to query active workflow: ${error.message}`);
  }
  return data?.id ?? null;
}

export async function logAgentStep(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  stepOrder: number,
  agentName: string,
  phase: string,
  summary: string,
  outputJson: Record<string, unknown>,
): Promise<void> {
  const { error } = await client.from("agent_steps").insert({
    demo_session_id: demoSessionId,
    workflow_run_id: runId,
    agent_name: agentName,
    step_order: stepOrder,
    phase,
    summary,
    output_json: outputJson,
  });
  if (error) {
    throw new Error(`Failed to log agent step: ${error.message}`);
  }
}

export async function logToolExecution(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  audit: ToolExecutionAudit,
): Promise<string> {
  const stored = sanitizeToolAuditForStorage(audit);
  const operation =
    stored.toolName.startsWith("create") || stored.toolName.startsWith("apply") ? "write" : "read";
  const { data, error } = await client
    .from("tool_executions")
    .insert({
      demo_session_id: demoSessionId,
      workflow_run_id: runId,
      tool_name: stored.toolName,
      operation_type: operation,
      input_hash: stored.inputHash,
      input_json: stored.inputJson,
      result_json: {
        payload: stored.resultJson,
        durationMs: stored.durationMs,
        invokedBy: stored.invokedBy,
        phase: stored.phase,
      },
      success: stored.success,
      error_code: stored.errorCode ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`Failed to log tool execution: ${error?.message ?? "unknown"}`);
  }
  return data.id;
}

export async function loadWorkflowTimeline(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
): Promise<{
  steps: Array<{
    id: string;
    agent_name: string;
    step_order: number;
    phase: string;
    summary: string;
    output_json: Record<string, unknown> | null;
    created_at: string;
  }>;
  tools: Array<{
    id: string;
    tool_name: string;
    success: boolean;
    operation_type: string;
    result_json: Record<string, unknown> | null;
    created_at: string;
  }>;
}> {
  const [{ data: steps, error: stepErr }, { data: tools, error: toolErr }] = await Promise.all([
    client
      .from("agent_steps")
      .select("id, agent_name, step_order, phase, summary, output_json, created_at")
      .eq("workflow_run_id", runId)
      .eq("demo_session_id", demoSessionId)
      .order("step_order", { ascending: true }),
    client
      .from("tool_executions")
      .select("id, tool_name, success, operation_type, result_json, created_at")
      .eq("workflow_run_id", runId)
      .eq("demo_session_id", demoSessionId)
      .order("created_at", { ascending: true }),
  ]);

  if (stepErr) throw new Error(stepErr.message);
  if (toolErr) throw new Error(toolErr.message);

  return {
    steps: (steps ?? []) as typeof steps extends Array<infer T> ? T[] : never,
    tools: (tools ?? []) as typeof tools extends Array<infer T> ? T[] : never,
  };
}