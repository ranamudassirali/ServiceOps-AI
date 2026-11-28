import type { DatabaseClient } from "@/lib/db/client";
import {
  executionModeFromState,
  type WorkflowRunSummary,
} from "@/lib/mission-control/workflow-selection";

export async function listRecentWorkflowRuns(
  client: DatabaseClient,
  demoSessionId: string,
  limit = 25,
): Promise<WorkflowRunSummary[]> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id, workflow_type, status, started_at, state_json")
    .eq("demo_session_id", demoSessionId)
    .order("started_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    runId: row.id as string,
    workflowType: row.workflow_type as string,
    status: row.status as string,
    startedAt: row.started_at as string,
    executionMode: executionModeFromState(row.state_json),
  }));
}