import { summarizeUsage, type WorkflowBudgetState } from "@/lib/llm/budget";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import type { RecoveryWorkflowState } from "@/lib/workflows/recovery-state";
import type { WorkflowRunRecord } from "@/lib/workflows/workflow-run-read";

const emptyBudget: WorkflowBudgetState = { requestCount: 0, replanAttempts: 0, usageRecords: [] };

export function buildMissionControlStatusPayload(run: WorkflowRunRecord) {
  if (run.workflow_type === "recovery") {
    const state = run.state_json as RecoveryWorkflowState;
    return {
      workflowType: "recovery" as const,
      runId: run.id,
      status: run.status,
      startedAt: run.started_at,
      stage: state.stage,
      executionMode: state.executionMode,
      disruptionId: state.disruptionId,
      impact: state.impact,
      impactAnalysis: state.impactAnalysis,
      recommendation: state.recommendation,
      strategiesConvergedAuthoritative: state.recommendation?.strategiesConverged ?? false,
      supervisor: state.supervisor,
      supervisorLlm: state.supervisorLlm,
      execution: state.execution,
      strategies: state.strategies,
      usage: summarizeUsage(emptyBudget),
      simulated: state.executionMode === "mock",
    };
  }

  const state = run.state_json as BookingWorkflowState;
  const budget = state.budget ?? emptyBudget;
  return {
    workflowType: "booking" as const,
    runId: run.id,
    status: run.status,
    startedAt: run.started_at,
    stage: state.stage,
    executionMode: state.executionMode,
    customerFacingResponse: state.customerFacingResponse,
    clarificationQuestion: state.clarificationQuestion,
    proposal: state.proposal,
    supervisor: state.supervisor,
    usage: summarizeUsage(budget),
    simulated: state.executionMode === "mock",
  };
}