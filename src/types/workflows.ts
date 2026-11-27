export type WorkflowId = "service-booking" | "service-recovery";

export type WorkflowPhase =
  | "planned"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed";

export type WorkflowRunMeta = {
  id: string;
  workflow: WorkflowId;
  phase: WorkflowPhase;
  sessionId: string;
  createdAt: string;
};