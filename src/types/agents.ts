/** Planned agent roles — implemented in Phase 2+. */
export type AgentRole =
  | "planner"
  | "intake"
  | "triage"
  | "recovery"
  | "supervisor"
  | "communication";

export type AgentDecisionSummary = {
  agent: AgentRole;
  summary: string;
  toolsUsed: string[];
  timestamp: string;
};