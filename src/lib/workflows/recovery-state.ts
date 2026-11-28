import type { ImpactSummary } from "@/lib/workflows/recovery-impact";
import type { ImpactAnalysisOutput, RecoveryPlannerOutput } from "@/lib/agents/recovery-schemas";
import type { RecoverySupervisorResult } from "@/lib/workflows/recovery-supervisor-validate";
import type { StrategyPlanResult, RecoveryStrategyId } from "@/lib/tools/logic/recovery-strategies";

export type RecoveryWorkflowStatus =
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type RecoveryWorkflowState = {
  runId: string;
  demoSessionId: string;
  disruptionId: string;
  executionMode: "mock" | "live";
  status: RecoveryWorkflowStatus;
  stage: string;
  impact?: ImpactSummary;
  impactAnalysis?: ImpactAnalysisOutput;
  strategies?: Array<{
    strategyId: RecoveryStrategyId;
    recoveryPlanId: string;
    metrics: StrategyPlanResult["metrics"];
    convergedSameAs?: RecoveryStrategyId;
  }>;
  recommendation?: RecoveryPlannerOutput;
  recommendedPlanId?: string;
  supervisor?: RecoverySupervisorResult;
  supervisorLlm?: { decision: string; summary: string };
  selectedStrategyId?: RecoveryStrategyId;
  selectedPlanId?: string;
  approvedPlanVersion?: number;
  approvalId?: string;
  replanAttempts: number;
  executionLease?: {
    ownerToken: string;
    fencingGeneration: number;
  };
  execution?: {
    applied?: boolean;
    appliedCount?: number;
    unresolvedCount?: number;
    notificationCount?: number;
    idempotencyKey?: string;
    recoveryPlanId?: string;
    approvedPlanVersion?: number;
  };
  failure?: {
    category?: string;
    message?: string;
    agent?: string;
    parseDiagnostics?: Record<string, unknown>;
  };
};

export function createInitialRecoveryState(params: {
  runId: string;
  demoSessionId: string;
  disruptionId: string;
  executionMode: "mock" | "live";
}): RecoveryWorkflowState {
  return {
    runId: params.runId,
    demoSessionId: params.demoSessionId,
    disruptionId: params.disruptionId,
    executionMode: params.executionMode,
    status: "running",
    stage: "impact",
    replanAttempts: 0,
  };
}