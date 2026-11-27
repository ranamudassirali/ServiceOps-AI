import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import type { LlmUsageRecord } from "@/lib/llm/types";

export type WorkflowBudgetState = {
  requestCount: number;
  replanAttempts: number;
  usageRecords: LlmUsageRecord[];
};

export function createBudgetState(): WorkflowBudgetState {
  return { requestCount: 0, replanAttempts: 0, usageRecords: [] };
}

export function assertRequestBudget(state: WorkflowBudgetState): void {
  if (state.requestCount > WORKFLOW_LLM_LIMITS.maxRequestsPerWorkflow) {
    throw new Error("WORKFLOW_LLM_BUDGET_EXCEEDED");
  }
}

export function recordProviderRequest(
  state: WorkflowBudgetState,
  usage?: LlmUsageRecord,
): WorkflowBudgetState {
  const next: WorkflowBudgetState = {
    ...state,
    requestCount: state.requestCount + 1,
    usageRecords: usage ? [...state.usageRecords, usage] : state.usageRecords,
  };
  assertRequestBudget(next);
  return next;
}

export function canReplan(state: WorkflowBudgetState): boolean {
  return state.replanAttempts < WORKFLOW_LLM_LIMITS.maxReplanAttempts;
}

export function incrementReplan(state: WorkflowBudgetState): WorkflowBudgetState {
  if (!canReplan(state)) {
    throw new Error("WORKFLOW_REPLAN_LIMIT_EXCEEDED");
  }
  return { ...state, replanAttempts: state.replanAttempts + 1 };
}

export function summarizeUsage(state: WorkflowBudgetState): {
  totalTokens: number;
  requestCount: number;
  measuredProviderCostUsd?: number;
} {
  let totalTokens = 0;
  let measuredProviderCostUsd = 0;
  let hasMeasuredCost = false;
  for (const u of state.usageRecords) {
    totalTokens += u.totalTokens;
    if (u.providerCostUsd != null && !u.estimated) {
      measuredProviderCostUsd += u.providerCostUsd;
      hasMeasuredCost = true;
    }
  }
  return {
    totalTokens,
    requestCount: state.requestCount,
    measuredProviderCostUsd: hasMeasuredCost ? measuredProviderCostUsd : undefined,
  };
}