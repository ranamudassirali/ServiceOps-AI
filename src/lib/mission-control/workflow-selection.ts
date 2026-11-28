export type WorkflowRunSummary = {
  runId: string;
  workflowType: string;
  status: string;
  startedAt: string;
  startedChicago?: string;
  executionMode: string | null;
};

/** URL `runId` takes precedence over session recent runs. */
export function resolveInitialRunId(queryRunId: string, recentRuns: WorkflowRunSummary[]): string {
  const trimmed = queryRunId.trim();
  if (trimmed) return trimmed;
  return recentRuns[0]?.runId ?? "";
}

export function isTerminalWorkflowStatus(status: string): boolean {
  return status === "completed" || status === "failed" || status === "cancelled";
}

export function executionModeFromState(stateJson: unknown): string | null {
  if (!stateJson || typeof stateJson !== "object") return null;
  const mode = (stateJson as { executionMode?: unknown }).executionMode;
  return typeof mode === "string" ? mode : null;
}