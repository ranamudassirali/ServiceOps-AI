import type { DatabaseClient } from "@/lib/db/client";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import type { RecoveryWorkflowState } from "@/lib/workflows/recovery-state";

export type WorkflowRunRecord = {
  id: string;
  status: string;
  workflow_type: "booking" | "recovery" | string;
  state_json: BookingWorkflowState | RecoveryWorkflowState | Record<string, unknown>;
  started_at: string;
};

export async function getWorkflowRunById(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
): Promise<WorkflowRunRecord | null> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id, status, workflow_type, state_json, started_at")
    .eq("id", runId)
    .eq("demo_session_id", demoSessionId)
    .maybeSingle();

  if (error) throw new Error(`Failed to load workflow run: ${error.message}`);
  if (!data) return null;
  return data as WorkflowRunRecord;
}