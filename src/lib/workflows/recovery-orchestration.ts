import { z } from "zod";
import type { DatabaseClient } from "@/lib/db/client";
import type { ToolContext } from "@/lib/tools/context";
import { createBudgetState } from "@/lib/llm/budget";
import { resolveLlmExecutionMode } from "@/lib/llm/provider";
import { assertGlobalProviderRateLimit } from "@/lib/llm/rate-limit";
import {
  acquireWorkflowExecutionLease,
  createWorkflowOwnerToken,
  releaseWorkflowExecutionLease,
} from "@/lib/workflows/workflow-lease";
import { loadSchedulingSnapshot } from "@/lib/tools/scheduling-snapshot";
import {
  buildRecoveryStrategyPlans,
  strategiesIdentical,
  toRecoveryPlanPayload,
  type RecoveryStrategyId,
} from "@/lib/tools/logic/recovery-strategies";
import { loadAffectedAppointmentContext } from "@/lib/workflows/recovery-impact";
import { runRecoverySupervisorValidation } from "@/lib/workflows/recovery-supervisor-validate";
import {
  impactAnalysisLlmOutputSchema,
  recoveryPlannerLlmOutputSchema,
  recoveryStrategyIdSchema,
  recoverySupervisorLlmOutputSchema,
} from "@/lib/agents/recovery-schemas";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { runRecoveryStructuredAgent } from "@/lib/workflows/recovery-structured-agent";
import {
  createInitialRecoveryState,
  type RecoveryWorkflowState,
} from "@/lib/workflows/recovery-state";
import {
  getRecoveryWorkflowRun,
  insertRecoveryWorkflowRun,
  logAgentStep,
  logToolExecution,
  supersedeStaleRecoveryWorkflows,
  stripExecutionLeaseFromRecoveryState,
  updateRecoveryWorkflowRun,
} from "@/lib/workflows/recovery-persistence";
import { insertRecoveryPlanRow, readPlanVersion } from "@/lib/workflows/recovery-plan-insert";

export const startRecoveryAnalysisSchema = z.object({
  disruptionId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

export type StartRecoveryResult = {
  runId: string;
  status: RecoveryWorkflowState["status"];
  state: RecoveryWorkflowState;
};

async function loadActiveDisruptionTechIds(ctx: ToolContext): Promise<Set<string>> {
  const { data } = await ctx.client
    .from("disruptions")
    .select("technician_id")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("status", "active");
  return new Set((data ?? []).map((d) => d.technician_id as string));
}

export async function runRecoveryAnalysisWorkflow(
  client: DatabaseClient,
  scope: { demoSessionId: string; sessionToken: string },
  input: z.infer<typeof startRecoveryAnalysisSchema>,
): Promise<StartRecoveryResult> {
  await assertGlobalProviderRateLimit(client, scope.demoSessionId);
  const toolCtx: ToolContext = { client, ...scope };
  const executionMode = resolveLlmExecutionMode();
  let budget = createBudgetState();

  const { data: disruption, error: disErr } = await client
    .from("disruptions")
    .select("*")
    .eq("id", input.disruptionId)
    .eq("demo_session_id", scope.demoSessionId)
    .single();
  if (disErr || !disruption) throw new Error("DISRUPTION_NOT_FOUND");

  let state = createInitialRecoveryState({
    runId: "pending",
    demoSessionId: scope.demoSessionId,
    disruptionId: input.disruptionId,
    executionMode,
  });

  const runId = await insertRecoveryWorkflowRun(client, scope.demoSessionId, state, input.idempotencyKey);
  state.runId = runId;
  const ownerToken = createWorkflowOwnerToken();
  const lease = await acquireWorkflowExecutionLease(client, {
    demoSessionId: scope.demoSessionId,
    workflowRunId: runId,
    workflowType: "recovery",
    disruptionId: input.disruptionId,
    ownerToken,
  });
  state.executionLease = lease;
  await supersedeStaleRecoveryWorkflows(
    client,
    scope.demoSessionId,
    input.disruptionId,
    runId,
    ownerToken,
  );
  await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "running", "leased");
  let stepOrder = 1;

  try {
  const from = new Date(disruption.unavailable_from as string);
  const until = disruption.unavailable_until ? new Date(disruption.unavailable_until as string) : null;

  const { contexts, summary } = await loadAffectedAppointmentContext(toolCtx, {
    technicianId: disruption.technician_id as string,
    unavailableFrom: from,
    unavailableUntil: until,
  });
  state.impact = summary;
  state.stage = "impact_done";

  await logToolExecution(client, scope.demoSessionId, runId, {
    toolName: "getAffectedAppointments",
    inputJson: { technicianId: disruption.technician_id, from: from.toISOString(), until: until?.toISOString() },
    resultJson: { count: summary.affectedCount, appointmentIds: summary.appointmentSummaries.map((a) => a.id) },
    success: true,
    durationMs: 0,
    inputHash: "impact",
    invokedBy: "orchestrator",
    phase: "impact",
  });

  const impactAgent = await runRecoveryStructuredAgent({
    role: "impact_analysis",
    outputSchema: impactAnalysisLlmOutputSchema,
    budget,
    toolCtx,
    workflowRunId: state.runId,
    userPrompt: JSON.stringify({
      affectedCount: summary.affectedCount,
      inProgress: summary.inProgressCount,
      valueAtRiskCents: summary.scheduledValueAtRiskCents,
    }),
  });
  budget = impactAgent.budget;
  state.impactAnalysis = {
    ...impactAgent.output,
    groundedAppointmentCount: summary.affectedCount,
    inProgressJobsFlagged: summary.inProgressCount,
  };

  await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "impact_analysis", "impact", impactAgent.output.riskSummary.slice(0, 200), {
    ...state.impactAnalysis,
    model: impactAgent.model,
    executionMode: impactAgent.executionMode,
    correctiveRetriesAttempted: impactAgent.correctiveRetriesAttempted,
    simulated: impactAgent.executionMode === "mock",
  });

  const snapshot = await loadSchedulingSnapshot(toolCtx);
  const activeDisruptionTechIds = await loadActiveDisruptionTechIds(toolCtx);
  const strategyPlans = buildRecoveryStrategyPlans({
    disruptionId: input.disruptionId,
    disruptedTechnicianId: disruption.technician_id as string,
    affected: contexts,
    snapshot,
    activeDisruptionTechIds,
    referenceDate: new Date(),
  });

  const planVersion = 1;
  const baseline: Record<
    string,
    { technicianId: string; start: string; end: string; status: string; quotedPriceCents: number }
  > = {};
  for (const c of contexts) {
    baseline[c.appointment.id] = {
      technicianId: c.appointment.technician_id,
      start: c.appointment.scheduled_start,
      end: c.appointment.scheduled_end,
      status: c.appointment.status,
      quotedPriceCents: c.appointment.quoted_price_cents,
    };
  }

  const persistedStrategies: NonNullable<RecoveryWorkflowState["strategies"]> = [];
  const validations = new Map<RecoveryStrategyId, Awaited<ReturnType<typeof runRecoverySupervisorValidation>>>();

  for (const plan of strategyPlans) {
    const payload = toRecoveryPlanPayload(
      input.disruptionId,
      plan.strategyId,
      planVersion,
      plan.assignments,
      plan.metrics,
      baseline,
    );

    const planSupervisor = await runRecoverySupervisorValidation(toolCtx, {
      affectedAppointmentIds: contexts.map((c) => c.appointment.id),
      assignments: plan.assignments,
      metrics: plan.metrics,
      disruptedTechnicianId: disruption.technician_id as string,
    });
    validations.set(plan.strategyId, planSupervisor);

    const planId = await insertRecoveryPlanRow(client, {
      demoSessionId: scope.demoSessionId,
      disruptionId: input.disruptionId,
      workflowRunId: runId,
      strategyId: plan.strategyId,
      planVersion,
      status: planSupervisor.decision === "accept" ? "proposed" : "rejected",
      planJson: payload,
      impactJson: plan.metrics,
      validation: planSupervisor,
    });

    persistedStrategies.push({
      strategyId: plan.strategyId,
      recoveryPlanId: planId,
      metrics: plan.metrics,
      convergedSameAs: plan.convergedSameAs,
    });
  }

  state.strategies = persistedStrategies;
  state.stage = "strategies_persisted";

  await logToolExecution(client, scope.demoSessionId, runId, {
    toolName: "generateRecoveryCandidates",
    inputJson: { disruptionId: input.disruptionId, strategyCount: strategyPlans.length },
    resultJson: { strategies: persistedStrategies.map((s) => s.strategyId) },
    success: true,
    durationMs: 0,
    inputHash: "strategies",
    invokedBy: "orchestrator",
    phase: "planning",
  });

  const converged = strategiesIdentical(strategyPlans);
  const compactStrategies = persistedStrategies.map((s) => ({
    id: s.strategyId,
    preserved: s.metrics.scheduledValuePreservedCents,
    unresolved: s.metrics.unresolvedCount,
    avgDelayMin: s.metrics.averageDelayMinutes,
    sameTime: s.metrics.sameTimeReassignmentCount,
  }));

  const planner = await runRecoveryStructuredAgent({
    role: "recovery_planner",
    outputSchema: recoveryPlannerLlmOutputSchema,
    budget,
    toolCtx,
    workflowRunId: state.runId,
    userPrompt: JSON.stringify({ strategies: compactStrategies, converged }),
  });
  budget = planner.budget;
  const recommended =
    persistedStrategies.find((s) => s.strategyId === planner.output.recommendedStrategyId) ??
    persistedStrategies[0]!;
  state.recommendation = {
    ...planner.output,
    strategiesConverged: converged,
    metricsUsed: {
      preservedCents: recommended.metrics.scheduledValuePreservedCents,
      averageDelayMinutes: recommended.metrics.averageDelayMinutes,
      unresolvedCount: recommended.metrics.unresolvedCount,
    },
  };
  state.recommendedPlanId = recommended.recoveryPlanId;
  state.selectedStrategyId = recommended.strategyId;
  state.selectedPlanId = recommended.recoveryPlanId;

  await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "recovery_planner", "planning", planner.output.rationale.slice(0, 200), {
    ...planner.output,
    strategiesConvergedAuthoritative: converged,
    model: planner.model,
    executionMode: planner.executionMode,
    correctiveRetriesAttempted: planner.correctiveRetriesAttempted,
    simulated: planner.executionMode === "mock",
  });

  const supervisor = validations.get(recommended.strategyId)!;
  state.supervisor = supervisor;

  const supervisorLlm = await runRecoveryStructuredAgent({
    role: "recovery_supervisor",
    outputSchema: recoverySupervisorLlmOutputSchema,
    budget,
    toolCtx,
    workflowRunId: state.runId,
    userPrompt: JSON.stringify({
      validationPassed: supervisor.decision === "accept",
      findingCount: supervisor.findings.length,
      metricsReconciled: supervisor.financialReconciled,
    }),
  });
  budget = supervisorLlm.budget;
  state.supervisorLlm = {
    decision: supervisorLlm.output.decision,
    summary: supervisorLlm.output.summary,
  };

  await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "supervisor", "supervisor", supervisor.summary.slice(0, 200), {
    deterministic: supervisor,
    llm: supervisorLlm.output,
    model: supervisorLlm.model,
    executionMode: supervisorLlm.executionMode,
    correctiveRetriesAttempted: supervisorLlm.correctiveRetriesAttempted,
    simulated: supervisorLlm.executionMode === "mock",
  });

  await logToolExecution(client, scope.demoSessionId, runId, {
    toolName: "validateRecoveryPlan",
    inputJson: { recoveryPlanId: recommended.recoveryPlanId },
    resultJson: supervisor,
    success: supervisor.decision === "accept",
    durationMs: 0,
    inputHash: "validate",
    invokedBy: "orchestrator",
    phase: "supervisor",
  });

  if (supervisor.decision !== "accept") {
    state.status = "failed";
    state.stage = "supervisor_rejected";
    await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
    return { runId, status: state.status, state };
  }

  const { data: approval, error: apprErr } = await client
    .from("approvals")
    .insert({
      demo_session_id: scope.demoSessionId,
      subject_type: "recovery_plan",
      subject_id: recommended.recoveryPlanId,
      status: "pending",
      requested_by: "recovery_workflow",
    })
    .select("id")
    .single();
  if (apprErr) throw new Error(apprErr.message);
  state.approvalId = approval!.id as string;
  state.status = "awaiting_approval";
  state.stage = "awaiting_approval";

  await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_approval", "leased");

  return { runId, status: state.status, state };
  } catch (err) {
    const failedState: RecoveryWorkflowState = {
      ...state,
      status: "failed",
      stage: err instanceof AgentParseError ? "agent_parse_failed" : "orchestrator_failed",
    };
    if (err instanceof AgentParseError) {
      failedState.failure = {
        category: err.diagnostics.category,
        message: err.userMessage,
        agent: err.diagnostics.agent,
        parseDiagnostics: {
          model: err.diagnostics.model,
          finishReason: err.diagnostics.finishReason,
          responseLength: err.diagnostics.responseLength,
          correctiveRetriesAttempted: err.diagnostics.correctiveRetriesAttempted,
          configuredMaxOutputTokens: err.diagnostics.configuredMaxOutputTokens,
          tokenUsage: err.diagnostics.tokenUsage,
        },
      };
      await logAgentStep(
        client,
        scope.demoSessionId,
        runId,
        stepOrder,
        err.diagnostics.agent ?? "recovery_agent",
        "parse_failure",
        err.userMessage.slice(0, 200),
        failedState.failure.parseDiagnostics ?? {},
      );
    } else {
      failedState.failure = {
        category: "ORCHESTRATOR_ERROR",
        message: err instanceof Error ? err.message : "Recovery analysis failed",
      };
    }
    state = failedState;
    await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
    throw err;
  } finally {
    await releaseWorkflowExecutionLease(client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: runId,
      ownerToken: lease.ownerToken,
      fencingGeneration: lease.fencingGeneration,
    }).catch(() => undefined);
  if (state.status === "awaiting_approval" || state.status === "failed") {
    await updateRecoveryWorkflowRun(
      client,
      runId,
      scope.demoSessionId,
      stripExecutionLeaseFromRecoveryState(state),
      state.status,
      "unleased",
    ).catch(() => undefined);
  }
  }
}

export const approveRecoverySchema = z.object({
  recoveryPlanId: z.string().uuid().optional(),
  strategyId: recoveryStrategyIdSchema.optional(),
  decisionNotes: z.string().max(500).optional(),
  idempotencyKey: z.string().min(8).max(128),
});

export const rejectRecoverySchema = z.object({
  recoveryPlanId: z.string().uuid().optional(),
  decisionNotes: z.string().max(500).optional(),
});

export async function approveRecoveryPlan(
  client: DatabaseClient,
  scope: { demoSessionId: string },
  runId: string,
  input: z.infer<typeof approveRecoverySchema>,
): Promise<{ ok: boolean; code?: string; message?: string; applied?: number; unresolved?: number }> {
  const run = await getRecoveryWorkflowRun(client, runId, scope.demoSessionId);
  if (!run) return { ok: false, code: "NOT_FOUND", message: "Workflow not found" };
  const state = run.state_json;

  let planId = input.recoveryPlanId ?? state.selectedPlanId;

  if (run.status === "completed" && state.execution?.applied) {
    if (!planId || !state.approvalId || state.approvedPlanVersion == null) {
      return { ok: false, code: "INVALID_STATE", message: "Completed workflow missing apply binding" };
    }
    if (planId !== state.selectedPlanId) {
      return { ok: false, code: "REPLAY_MISMATCH", message: "Replay plan does not match workflow selected plan" };
    }
    const { data: planRow, error: planErr } = await client
      .from("recovery_plans")
      .select("status, plan_version")
      .eq("id", planId)
      .eq("demo_session_id", scope.demoSessionId)
      .single();
    if (planErr || !planRow) {
      return { ok: false, code: "NOT_FOUND", message: "Recovery plan not found for replay" };
    }
    if (planRow.plan_version !== state.approvedPlanVersion) {
      return { ok: false, code: "REPLAY_MISMATCH", message: "Replay plan version does not match approved version" };
    }
    if (planRow.status !== "applied" && planRow.status !== "partial") {
      return { ok: false, code: "REPLAY_MISMATCH", message: "Recovery plan row is not in an applied state" };
    }

    const { invokeApplyRecoveryPlanTransactional } = await import("@/lib/db/recovery-rpc");
    const replay = await invokeApplyRecoveryPlanTransactional(client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: runId,
      recoveryPlanId: planId,
      approvalId: state.approvalId,
      idempotencyKey: input.idempotencyKey,
      planVersion: state.approvedPlanVersion,
    });
    if (!replay.ok) {
      return { ok: false, code: replay.code, message: replay.message };
    }
    return {
      ok: true,
      applied: replay.applied ?? state.execution.appliedCount,
      unresolved: replay.unresolved ?? state.execution.unresolvedCount,
    };
  }

  if (run.status !== "awaiting_approval") {
    return { ok: false, code: "INVALID_STATE", message: "Workflow is not awaiting approval" };
  }
  if (input.strategyId && state.strategies) {
    const alt = state.strategies.find((s) => s.strategyId === input.strategyId);
    if (!alt) return { ok: false, code: "INVALID_STRATEGY", message: "Strategy not in workflow" };
    const planRow = await client
      .from("recovery_plans")
      .select("supervisor_json, validation_json, status")
      .eq("id", alt.recoveryPlanId)
      .single();
    const validation = planRow.data?.supervisor_json as { decision?: string } | null;
    if (validation?.decision !== "accept" || planRow.data?.status !== "proposed") {
      return { ok: false, code: "VALIDATION_REQUIRED", message: "Alternate strategy must pass supervisor validation" };
    }
    planId = alt.recoveryPlanId;
    state.selectedStrategyId = alt.strategyId;
    state.selectedPlanId = planId;
  }

  if (!planId || !state.approvalId) {
    return { ok: false, code: "INVALID_STATE", message: "Missing plan or approval" };
  }

  await client
    .from("approvals")
    .update({
      status: "approved",
      subject_id: planId,
      decided_at: new Date().toISOString(),
      decision_notes: input.decisionNotes ?? "Manager approved recovery plan",
      updated_at: new Date().toISOString(),
    })
    .eq("id", state.approvalId)
    .eq("demo_session_id", scope.demoSessionId);

  const planVersion = await readPlanVersion(client, planId);
  state.approvedPlanVersion = planVersion;
  state.selectedPlanId = planId;
  await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_approval", "unleased");

  const { invokeApplyRecoveryPlanTransactional } = await import("@/lib/db/recovery-rpc");
  const rpc = await invokeApplyRecoveryPlanTransactional(client, {
    demoSessionId: scope.demoSessionId,
    workflowRunId: runId,
    recoveryPlanId: planId,
    approvalId: state.approvalId,
    idempotencyKey: input.idempotencyKey,
    planVersion,
  });

  if (!rpc.ok) return { ok: false, code: rpc.code, message: rpc.message };

  state.execution = {
    applied: true,
    appliedCount: rpc.applied,
    unresolvedCount: rpc.unresolved,
    notificationCount: rpc.notifications,
    idempotencyKey: input.idempotencyKey,
    recoveryPlanId: planId,
    approvedPlanVersion: planVersion,
  };
  state.status = "completed";
  await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "completed", "unleased");

  return { ok: true, applied: rpc.applied, unresolved: rpc.unresolved };
}

export async function rejectRecoveryPlan(
  client: DatabaseClient,
  scope: { demoSessionId: string },
  runId: string,
  input: z.infer<typeof rejectRecoverySchema>,
): Promise<void> {
  const run = await getRecoveryWorkflowRun(client, runId, scope.demoSessionId);
  if (!run) throw new Error("NOT_FOUND");
  if (run.status !== "awaiting_approval") throw new Error("INVALID_STATE");

  const planId = input.recoveryPlanId ?? run.state_json.selectedPlanId;
  if (!run.state_json.approvalId) throw new Error("INVALID_STATE");

  await client
    .from("approvals")
    .update({
      status: "rejected",
      decided_at: new Date().toISOString(),
      decision_notes: input.decisionNotes ?? "Manager rejected recovery plan",
      updated_at: new Date().toISOString(),
    })
    .eq("id", run.state_json.approvalId)
    .eq("demo_session_id", scope.demoSessionId);

  if (planId) {
    await client
      .from("recovery_plans")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", planId);
  }

  const state = { ...run.state_json, status: "cancelled" as const, stage: "rejected" };
  await updateRecoveryWorkflowRun(client, runId, scope.demoSessionId, state, "cancelled", "unleased");
}