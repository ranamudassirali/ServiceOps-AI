import { z } from "zod";
import type { DatabaseClient } from "@/lib/db/client";
import type { ToolContext } from "@/lib/tools/context";
import { findCustomer } from "@/lib/tools/customers";
import { classifySafetyConcern } from "@/lib/validation/safety";
import {
  plannerPlanSchema,
  intakeOutputSchema,
  triageOutputSchema,
  supervisorOutputSchema,
} from "@/lib/agents/schemas";
import { getBookingAgentDefinition } from "@/lib/agents/definitions";
import { runAgentToolLoop } from "@/lib/llm/tool-loop";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { canReplan, incrementReplan } from "@/lib/llm/budget";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import { resolveLlmExecutionMode } from "@/lib/llm/provider";
import { assertGlobalProviderRateLimit } from "@/lib/llm/rate-limit";
import {
  acquireWorkflowExecutionLease,
  createWorkflowOwnerToken,
  releaseWorkflowExecutionLease,
} from "@/lib/workflows/workflow-lease";
import { detectDemoScenario } from "@/lib/workflows/demo-scenarios";
import {
  assembleServiceProposal,
  customerFromToolAudits,
  runSupervisorValidationTools,
} from "@/lib/workflows/proposal-assembler";
import { validateProposalAgainstPreferences } from "@/lib/workflows/scheduling-preference";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import {
  createInitialBookingState,
  type BookingWorkflowState,
} from "@/lib/workflows/booking-state";
import {
  findActiveWorkflowRun,
  getWorkflowRun,
  insertWorkflowRun,
  logAgentStep,
  logToolExecution,
  stripExecutionLeaseFromBookingState,
  updateWorkflowRun,
} from "@/lib/workflows/persistence";
import { validatePortalProposalCustomer } from "@/lib/customer/portal-proposal-guard";
import { reconcileIntakeOutput } from "@/lib/workflows/intake-reconcile";
import { applyIntakeGrounding } from "@/lib/workflows/intake-grounding";
import { validateProposalAgainstGrounding } from "@/lib/workflows/proposal-consistency";
import {
  DUPLICATE_VALIDATION_UNAVAILABLE_CODE,
  findDuplicateCustomerServiceBooking,
} from "@/lib/workflows/duplicate-booking";
import {
  buildDuplicateCustomerMessage,
  logDeterministicValidationRejection,
  terminateBookingBusinessError,
} from "@/lib/workflows/booking-business-error";
import {
  extractRequestGrounding,
  groundingRequiresExplicitService,
  resolveGroundedServiceCode,
} from "@/lib/workflows/request-grounding";
import {
  applyCatalogueToTriage,
  formatCatalogueForPrompt,
  loadCompactServiceCatalogWithAudit,
  resolveServiceCodeAgainstCatalog,
  triageNeedsServiceClarification,
} from "@/lib/workflows/service-catalog";

export const startBookingInputSchema = z.object({
  customerRequest: z.string().min(3).max(WORKFLOW_LLM_LIMITS.maxCustomerRequestChars),
  /** Server-validated catalogue code from customer portal shortcuts (optional). */
  serviceCode: z.string().min(2).max(32).optional(),
  /** Ignored for authorization — session comes from cookie only. */
  idempotencyKey: z.string().min(8).max(128).optional(),
});

export type StartBookingResult = {
  runId: string;
  status: BookingWorkflowState["status"];
  state: BookingWorkflowState;
};

export async function runBookingPreparationWorkflow(
  client: DatabaseClient,
  scope: { demoSessionId: string; sessionToken: string },
  input: z.infer<typeof startBookingInputSchema>,
  options?: {
    portalCustomerId?: string;
    bookingChannel?: "customer_portal" | "operations";
    structuredServiceCode?: string;
  },
): Promise<StartBookingResult> {
  const active = await findActiveWorkflowRun(client, scope.demoSessionId);
  if (active) {
    throw new Error("ACTIVE_WORKFLOW_EXISTS");
  }

  await assertGlobalProviderRateLimit(client, scope.demoSessionId);

  const scenarioId = detectDemoScenario(input.customerRequest);
  const executionMode = resolveLlmExecutionMode();
  const referenceDateIso = new Date().toISOString();

  let state = createInitialBookingState({
    runId: "pending",
    demoSessionId: scope.demoSessionId,
    customerRequest: input.customerRequest,
    scenarioId,
    executionMode,
    referenceDateIso,
    portalCustomerId: options?.portalCustomerId,
    bookingChannel: options?.bookingChannel,
    structuredServiceCode: options?.structuredServiceCode,
  });

  const runId = await insertWorkflowRun(client, scope.demoSessionId, state, input.idempotencyKey);
  state.runId = runId;
  const ownerToken = createWorkflowOwnerToken();
  const lease = await acquireWorkflowExecutionLease(client, {
    demoSessionId: scope.demoSessionId,
    workflowRunId: runId,
    workflowType: "booking",
    ownerToken,
  });
  state.executionLease = lease;
  await updateWorkflowRun(client, runId, scope.demoSessionId, state, "running", "leased");

  const toolCtx: ToolContext = { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken };
  let stepOrder = 1;

  try {
    const safety = classifySafetyConcern(input.customerRequest);
    state.safety = safety;
    state.stage = "safety_precheck";
    if (safety.hazardous) {
      state.status = "escalated";
      state.customerFacingResponse =
        safety.escalation === "emergency_script"
          ? "This may be a life-safety emergency. Leave the area, call 911, and do not operate equipment. Our dispatch team will follow safety protocol."
          : "We detected a possible safety hazard. Please leave the area and contact emergency services if needed. A supervisor will escalate immediately — do not schedule a standard visit.";
      await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "safety", "safety_precheck", "Safety escalation triggered.", {
        safety,
        executionMode,
      });
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "escalated", "leased");
      return { runId, status: state.status, state };
    }

    state = await executeAgentPhase({
      client,
      toolCtx,
      state,
      runId,
      stepOrder: stepOrder++,
      role: "planner",
      userPrompt: input.customerRequest,
      schema: plannerPlanSchema,
      phase: "planning",
      onSuccess: (out, draft) => {
        draft.plan = out;
        draft.stage = "planning";
      },
    });
    stepOrder += 1;

    state = await runIntakePhase({
      client,
      toolCtx,
      state,
      runId,
      stepOrder: stepOrder++,
      customerRequest: input.customerRequest,
    });
    stepOrder += 2;

    if (state.status === "awaiting_clarification") {
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_clarification", "leased");
      return { runId, status: state.status, state };
    }

    const triageRun = await runTriagePhase({
      client,
      toolCtx,
      state,
      runId,
      stepOrder: stepOrder++,
      customerRequest: input.customerRequest,
    });
    state = triageRun.state;
    stepOrder += triageRun.correctiveAttempted ? 3 : 2;

    if (state.status === "awaiting_clarification") {
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_clarification", "leased");
      return { runId, status: state.status, state };
    }

    return await completeBookingFromProposal(
      client,
      scope,
      toolCtx,
      runId,
      state,
      stepOrder,
      input.customerRequest,
    );
  } catch (err) {
    state.status = "failed";
    if (err instanceof AgentParseError) {
      const diagnostics = { ...err.diagnostics, workflowRunId: runId };
      state.errors.push({
        code: err.diagnostics.category,
        message: err.userMessage,
        at: new Date().toISOString(),
        parseDiagnostics: diagnostics,
      });
      await logAgentStep(client, scope.demoSessionId, runId, stepOrder, err.diagnostics.agent ?? "unknown", "parse_failure", err.userMessage, {
        parseDiagnostics: diagnostics,
        executionMode: err.diagnostics.executionMode,
      });
    } else {
      state.errors.push({
        code: "WORKFLOW_FAILED",
        message: err instanceof Error ? err.message : "Unknown workflow failure",
        at: new Date().toISOString(),
      });
    }
    await updateWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
    if (err instanceof AgentParseError) {
      err.diagnostics.workflowRunId = runId;
    }
    throw err;
  } finally {
    await releaseWorkflowExecutionLease(client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: runId,
      ownerToken: lease.ownerToken,
      fencingGeneration: lease.fencingGeneration,
    }).catch(() => undefined);
    await persistWorkflowHandoffWithoutLease(client, runId, scope.demoSessionId, state).catch(() => undefined);
  }
}

async function persistWorkflowHandoffWithoutLease(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
  state: BookingWorkflowState,
): Promise<void> {
  const handoffStatuses = new Set<BookingWorkflowState["status"]>([
    "awaiting_confirmation",
    "awaiting_clarification",
    "escalated",
    "failed",
  ]);
  if (!handoffStatuses.has(state.status)) return;
  await updateWorkflowRun(
    client,
    runId,
    demoSessionId,
    stripExecutionLeaseFromBookingState(state),
    state.status,
    "unleased",
  );
}

export async function continueBookingAfterClarification(
  client: DatabaseClient,
  scope: { demoSessionId: string; sessionToken: string },
  runId: string,
  clarificationResponse: string,
): Promise<StartBookingResult> {
  const run = await getWorkflowRun(client, runId, scope.demoSessionId);
  if (!run) throw new Error("WORKFLOW_NOT_FOUND");
  if (run.status !== "awaiting_clarification") throw new Error("WORKFLOW_NOT_AWAITING_CLARIFICATION");

  const prior = run.state_json;
  const mergedRequest = `${prior.customerRequest}\n\nClarification: ${clarificationResponse}`;
  let state: BookingWorkflowState = {
    ...prior,
    customerRequest: mergedRequest,
    clarificationResponse,
    status: "running",
    stage: "clarification",
    clarificationQuestion: undefined,
    customerFacingResponse: undefined,
  };

  const leaseToken = state.executionLease?.ownerToken ?? createWorkflowOwnerToken();
  const lease = await acquireWorkflowExecutionLease(client, {
    demoSessionId: scope.demoSessionId,
    workflowRunId: runId,
    workflowType: "booking",
    ownerToken: leaseToken,
  });
  state.executionLease = lease;
  await updateWorkflowRun(client, runId, scope.demoSessionId, state, "running", "leased");

  const toolCtx: ToolContext = { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken };
  let stepOrder = await nextAgentStepOrder(client, runId, scope.demoSessionId);

  try {
    state = await runIntakePhase({
      client,
      toolCtx,
      state,
      runId,
      stepOrder: stepOrder++,
      customerRequest: mergedRequest,
    });

    if (state.status === "awaiting_clarification") {
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_clarification", "leased");
      return { runId, status: state.status, state };
    }

    const triageRun = await runTriagePhase({
      client,
      toolCtx,
      state,
      runId,
      stepOrder: stepOrder++,
      customerRequest: mergedRequest,
    });
    state = triageRun.state;
    stepOrder += triageRun.correctiveAttempted ? 3 : 2;

    if (state.status === "awaiting_clarification") {
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_clarification", "leased");
      return { runId, status: state.status, state };
    }

    return await completeBookingFromProposal(client, scope, toolCtx, runId, state, stepOrder, mergedRequest);
  } catch (err) {
    state.status = "failed";
    if (err instanceof AgentParseError) {
      const diagnostics = { ...err.diagnostics, workflowRunId: runId };
      state.errors.push({
        code: err.diagnostics.category,
        message: err.userMessage,
        at: new Date().toISOString(),
        parseDiagnostics: diagnostics,
      });
      err.diagnostics.workflowRunId = runId;
    } else {
      state.errors.push({
        code: "WORKFLOW_FAILED",
        message: err instanceof Error ? err.message : "Unknown workflow failure",
        at: new Date().toISOString(),
      });
    }
    await updateWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
    throw err;
  } finally {
    await releaseWorkflowExecutionLease(client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: runId,
      ownerToken: lease.ownerToken,
      fencingGeneration: lease.fencingGeneration,
    }).catch(() => undefined);
    await persistWorkflowHandoffWithoutLease(client, runId, scope.demoSessionId, state).catch(() => undefined);
  }
}

async function nextAgentStepOrder(client: DatabaseClient, runId: string, demoSessionId: string): Promise<number> {
  const { data } = await client
    .from("agent_steps")
    .select("step_order")
    .eq("workflow_run_id", runId)
    .eq("demo_session_id", demoSessionId)
    .order("step_order", { ascending: false })
    .limit(1);
  const max = data?.[0]?.step_order ?? 0;
  return max + 1;
}

async function runIntakePhase(params: {
  client: DatabaseClient;
  toolCtx: ToolContext;
  state: BookingWorkflowState;
  runId: string;
  stepOrder: number;
  customerRequest: string;
}): Promise<BookingWorkflowState> {
  const afterAgent = await executeAgentPhase({
    client: params.client,
    toolCtx: params.toolCtx,
    state: params.state,
    runId: params.runId,
    stepOrder: params.stepOrder,
    role: "intake",
    userPrompt: params.customerRequest,
    schema: intakeOutputSchema,
    phase: "intake",
    onSuccess: (out, draft) => {
      draft.intake = out;
    },
  });

  const recentAudits = await loadRecentToolAudits(params.client, params.runId, params.toolCtx.demoSessionId);
  let reconciled = reconcileIntakeOutput(afterAgent.intake!, params.customerRequest, mapAuditsForReconcile(recentAudits));

  const { entries: catalogEntries } = await loadCompactServiceCatalogWithAudit(params.toolCtx, "intake_grounding");
  const grounded = await applyIntakeGrounding({
    ctx: params.toolCtx,
    intake: reconciled,
    customerRequest: params.customerRequest,
    catalog: catalogEntries,
    portalCustomerId: params.state.portalCustomerId,
    bookingChannel: params.state.bookingChannel,
    structuredServiceCode: params.state.structuredServiceCode,
  });

  if (!grounded.ok) {
    reconciled = {
      ...reconciled,
      status: "needs_clarification",
      missingFields: ["customerEmailOrPhone"],
      clarificationMessage: grounded.clarificationMessage,
    };
  } else {
    reconciled = grounded.intake;
  }

  const state: BookingWorkflowState = {
    ...afterAgent,
    intake: reconciled,
    stage: reconciled.status === "needs_clarification" ? "clarification" : "intake",
    status: reconciled.status === "needs_clarification" ? "awaiting_clarification" : "running",
    clarificationQuestion:
      reconciled.status === "needs_clarification"
        ? (reconciled.clarificationMessage ?? "More information is required.")
        : undefined,
    missingInformation: reconciled.status === "needs_clarification" ? reconciled.missingFields : [],
    customerFacingResponse:
      reconciled.status === "needs_clarification"
        ? (reconciled.clarificationMessage ?? "More information is required.")
        : afterAgent.customerFacingResponse,
  };

  await logAgentStep(
    params.client,
    params.toolCtx.demoSessionId,
    params.runId,
    params.stepOrder + 1,
    "intake",
    "intake_reconcile",
    reconciled.status === "complete" ? "Intake reconciled as complete." : state.clarificationQuestion!,
    { intake: reconciled, reconciled: true },
  );

  return state;
}

function mapAuditsForReconcile(
  rows: Array<{ toolName: string; resultJson: unknown; success: boolean }>,
): ToolExecutionAudit[] {
  return rows.map((row) => ({
    toolName: row.toolName as ToolExecutionAudit["toolName"],
    success: row.success,
    durationMs: 0,
    inputHash: "",
    inputJson: {},
    resultJson: row.resultJson,
  }));
}

type TriagePhaseResult = { state: BookingWorkflowState; correctiveAttempted: boolean };

async function runTriagePhase(params: {
  client: DatabaseClient;
  toolCtx: ToolContext;
  state: BookingWorkflowState;
  runId: string;
  stepOrder: number;
  customerRequest: string;
}): Promise<TriagePhaseResult> {
  const { entries, audit } = await loadCompactServiceCatalogWithAudit(params.toolCtx);
  let state = await persistToolAudits(params.client, params.toolCtx.demoSessionId, params.runId, params.state, [audit]);
  await logAgentStep(
    params.client,
    params.toolCtx.demoSessionId,
    params.runId,
    params.stepOrder,
    "orchestrator",
    "catalogue_grounding",
    `Loaded ${entries.length} catalogue services for triage.`,
    { serviceCodes: entries.map((e) => e.code) },
  );

  const catalogBlock = formatCatalogueForPrompt(entries);
  const intakeJson = JSON.stringify(params.state.intake);
  let correctiveAttempted = false;

  state = await executeAgentPhase({
    client: params.client,
    toolCtx: params.toolCtx,
    state,
    runId: params.runId,
    stepOrder: params.stepOrder + 1,
    role: "triage",
    userPrompt: `${params.customerRequest}\n\nSession catalogue (use exact code only):\n${catalogBlock}\n\nIntake: ${intakeJson}`,
    schema: triageOutputSchema,
    phase: "triage",
    onSuccess: (out, draft) => {
      draft.triage = out;
      draft.stage = "triage";
    },
  });

  let resolved = resolveServiceCodeAgainstCatalog(state.triage!.serviceCode, entries);

  if (!resolved.ok && assertRequestBudgetRoom(state.budget)) {
    correctiveAttempted = true;
    const codes = entries.map((e) => e.code).join(", ");
    state = await executeAgentPhase({
      client: params.client,
      toolCtx: params.toolCtx,
      state,
      runId: params.runId,
      stepOrder: params.stepOrder + 2,
      role: "triage",
      userPrompt: `Prior serviceCode "${state.triage!.serviceCode}" is invalid. Choose ONLY one exact code from: ${codes}.\nRequest: ${params.customerRequest.slice(0, 600)}\nIntake: ${intakeJson}`,
      schema: triageOutputSchema,
      phase: "triage_corrective",
      onSuccess: (out, draft) => {
        draft.triage = out;
        draft.stage = "triage";
      },
    });
    resolved = resolveServiceCodeAgainstCatalog(state.triage!.serviceCode, entries);
  }

  if (!resolved.ok) {
    state.status = "awaiting_clarification";
    state.stage = "clarification";
    state.clarificationQuestion = triageNeedsServiceClarification(params.customerRequest, resolved);
    state.missingInformation = ["serviceCode"];
    state.customerFacingResponse = state.clarificationQuestion;
    return { state, correctiveAttempted };
  }

  state.triage = applyCatalogueToTriage(state.triage!, resolved);

  const grounding = extractRequestGrounding(params.customerRequest, entries, {
    structuredServiceCode: params.state.structuredServiceCode,
  });
  const groundedCode = resolveGroundedServiceCode(grounding, entries);
  if (
    groundedCode &&
    params.state.scenarioId !== "supervisor_reject_fixture" &&
    (groundingRequiresExplicitService(grounding) || grounding.structuredServiceCode)
  ) {
    state.triage = {
      ...state.triage!,
      serviceCode: groundedCode,
      decisionSummary: `Catalogue service ${groundedCode} requested explicitly in customer message.`,
    };
  }

  state.status = "running";
  return { state, correctiveAttempted };
}

function assertRequestBudgetRoom(budget: BookingWorkflowState["budget"]): boolean {
  return budget.requestCount < WORKFLOW_LLM_LIMITS.maxRequestsPerWorkflow - 1;
}

async function failPortalCustomerMismatch(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  state: BookingWorkflowState,
  message: string,
): Promise<StartBookingResult> {
  state.status = "failed";
  state.customerFacingResponse = message;
  state.errors.push({
    code: "PORTAL_CUSTOMER_MISMATCH",
    message,
    at: new Date().toISOString(),
  });
  await updateWorkflowRun(client, runId, demoSessionId, state, "failed", "leased");
  return { runId, status: state.status, state };
}

async function guardPortalProposalOrFail(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  state: BookingWorkflowState,
): Promise<StartBookingResult | null> {
  const guard = validatePortalProposalCustomer(state);
  if (guard.ok) return null;
  return failPortalCustomerMismatch(client, demoSessionId, runId, state, guard.message);
}

async function failOnDuplicateCustomerAppointment(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  state: BookingWorkflowState,
  stepOrder: number,
  toolCtx: ToolContext,
  customer: { id: string } | null,
): Promise<StartBookingResult | null> {
  if (!customer || !state.proposal?.slotStart || !state.proposal.slotEnd) return null;
  const dup = await findDuplicateCustomerServiceBooking(toolCtx, {
    customerId: customer.id,
    serviceId: state.proposal.serviceId,
    address: state.proposal.address,
    slotStart: state.proposal.slotStart,
    slotEnd: state.proposal.slotEnd,
  });
  if (dup.status === "clear") return null;
  if (dup.status === "unavailable") {
    return terminateBookingBusinessError({
      client,
      demoSessionId,
      runId,
      state,
      stepOrder,
      code: DUPLICATE_VALIDATION_UNAVAILABLE_CODE,
      customerMessage: dup.message,
    });
  }
  return terminateBookingBusinessError({
    client,
    demoSessionId,
    runId,
    state,
    stepOrder,
    code: "DUPLICATE_CUSTOMER_APPOINTMENT",
    customerMessage: buildDuplicateCustomerMessage(dup),
    existingAppointmentId: dup.existingAppointmentId,
  });
}

async function completeBookingFromProposal(
  client: DatabaseClient,
  scope: { demoSessionId: string; sessionToken: string },
  toolCtx: ToolContext,
  runId: string,
  state: BookingWorkflowState,
  stepOrder: number,
  customerRequest: string,
): Promise<StartBookingResult> {
  const intakeCheck = intakeOutputSchema.safeParse(state.intake);
  const triageCheck = triageOutputSchema.safeParse(state.triage);
  if (!intakeCheck.success || !triageCheck.success) {
    const message = !intakeCheck.success
      ? `Intake output invalid: ${intakeCheck.error?.message ?? "unknown"}`
      : `Triage output invalid: ${triageCheck.error?.message ?? "unknown"}`;
    state.status = "failed";
    state.errors.push({ code: "AGENT_OUTPUT_MISSING", message, at: new Date().toISOString() });
    await updateWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
    throw new Error(message);
  }

  state.stage = "proposal_assembly";
  const intakeAudits = await loadRecentToolAudits(client, runId, scope.demoSessionId);
  let customer = customerFromToolAudits(intakeAudits);
  if (state.intake?.customerId) {
    const resolved = await findCustomer(toolCtx, { customerId: state.intake.customerId });
    if (resolved.ok && resolved.data) customer = resolved.data;
  }
  const assembled = await assembleServiceProposal(
    toolCtx,
    intakeCheck.data,
    state.triage ?? triageCheck.data,
    customer,
    new Date(state.referenceDateIso),
  );
  state = await persistToolAudits(client, scope.demoSessionId, runId, state, assembled.audits);
  const proposalResult = assembled.result;

  if (!proposalResult.ok) {
    if (proposalResult.code === "NO_SERVICE") {
      state.status = "awaiting_clarification";
      state.clarificationQuestion =
        "The selected service code is not in our catalogue for this session. Please confirm which service you need (for example AC_DIAG for AC diagnostic).";
      state.customerFacingResponse = state.clarificationQuestion;
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_clarification", "leased");
      return { runId, status: state.status, state };
    }
    if (
      proposalResult.code === "NO_SLOTS" ||
      proposalResult.code === "NO_TECH" ||
      proposalResult.code === "SCHEDULE_PREFERENCE"
    ) {
      state.status = "escalated";
      state.customerFacingResponse = `We could not prepare a booking proposal: ${proposalResult.message}`;
      await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "orchestrator", "proposal_assembly", proposalResult.message, {
        code: proposalResult.code,
      });
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "escalated", "leased");
      return { runId, status: state.status, state };
    }
    throw new Error(proposalResult.message);
  }

  state.proposal = proposalResult.proposal;
  await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "orchestrator", "proposal_assembly", "Assembled validated service proposal candidates.", {
    proposal: state.proposal,
  });

  let accepted = false;
  let duplicateTerminal = await failOnDuplicateCustomerAppointment(
    client,
    scope.demoSessionId,
    runId,
    state,
    stepOrder++,
    toolCtx,
    customer,
  );
  if (duplicateTerminal) return duplicateTerminal;

  while (!accepted) {
    duplicateTerminal = await failOnDuplicateCustomerAppointment(
      client,
      scope.demoSessionId,
      runId,
      state,
      stepOrder++,
      toolCtx,
      customer,
    );
    if (duplicateTerminal) return duplicateTerminal;

    state.stage = "supervision";

    const supervisorToolRun = await runSupervisorValidationTools(toolCtx, state.proposal!);
    state = await persistToolAudits(client, scope.demoSessionId, runId, state, supervisorToolRun.audits);

    const schedulePreference = validateProposalAgainstPreferences(
      intakeCheck.data,
      state.proposal!.slotStart!,
      state.referenceDateIso,
    );

    const supervisorPrompt = JSON.stringify({
      customerRequest,
      intake: state.intake,
      triage: state.triage,
      proposal: state.proposal,
      priorRejections: state.supervisorHistory,
      supervisorValidationSummary: supervisorToolRun.validation.ok
        ? {
            valid: supervisorToolRun.validation.data.valid,
            blockingErrors: supervisorToolRun.validation.data.errors.filter(
              (e) => e.code !== "CONFIRMATION_REQUIRED",
            ),
          }
        : { toolErrors: supervisorToolRun.validation.errors },
      schedulePreference,
    });

    state = await executeAgentPhase({
      client,
      toolCtx,
      state,
      runId,
      stepOrder: stepOrder++,
      role: "supervisor",
      userPrompt: supervisorPrompt,
      schema: supervisorOutputSchema,
      phase: "supervision",
      onSuccess: (out, draft) => {
        draft.supervisor = out;
        draft.supervisorHistory = [...draft.supervisorHistory, out];
      },
    });
    stepOrder += 1;

    if (state.supervisor?.decision === "accept") {
      const catalogForConsistency = await loadCompactServiceCatalogWithAudit(toolCtx, "proposal_consistency");
      const grounding = extractRequestGrounding(customerRequest, catalogForConsistency.entries, {
        structuredServiceCode: state.structuredServiceCode,
      });
      const consistencyCustomer = customer ?? customerFromToolAudits(intakeAudits);
      const consistencyCheck =
        consistencyCustomer && state.proposal
          ? validateProposalAgainstGrounding({
              proposal: state.proposal,
              grounding,
              customer: consistencyCustomer,
              catalog: catalogForConsistency.entries,
              triage: state.triage!,
              scenarioId: state.scenarioId,
              customerRequest,
              bookingChannel: state.bookingChannel,
            })
          : { ok: true as const };

      if (!consistencyCheck.ok) {
        await logDeterministicValidationRejection(
          client,
          scope.demoSessionId,
          runId,
          stepOrder++,
          state,
          "PROPOSAL_CONSISTENCY",
          "Deterministic validation rejected this candidate: proposal does not satisfy authoritative request constraints.",
          { findings: consistencyCheck.findings },
        );
      } else if (!schedulePreference.ok) {
        await logDeterministicValidationRejection(
          client,
          scope.demoSessionId,
          runId,
          stepOrder++,
          state,
          "SCHEDULE_PREFERENCE",
          `Deterministic validation rejected this candidate: ${schedulePreference.message}`,
        );
      } else if (
        !supervisorToolRun.validation.ok ||
        (!supervisorToolRun.validation.data.valid &&
          supervisorToolRun.validation.data.errors.some((e) => e.code !== "CONFIRMATION_REQUIRED"))
      ) {
        const findings = supervisorToolRun.validation.ok
          ? supervisorToolRun.validation.data.errors.map((e) => ({ code: e.code, message: e.message }))
          : supervisorToolRun.validation.errors.map((e) => ({ code: e.code, message: e.message }));
        await logDeterministicValidationRejection(
          client,
          scope.demoSessionId,
          runId,
          stepOrder++,
          state,
          "BOOKING_VALIDATION",
          "Deterministic validation rejected this candidate: supervisor tooling validation failed.",
          { findings },
        );
      } else {
        accepted = true;
        state.status = "awaiting_confirmation";
        state.customerFacingResponse = buildCustomerProposalMessage(state);
        {
          const failed = await guardPortalProposalOrFail(client, scope.demoSessionId, runId, state);
          if (failed) return failed;
        }
        break;
      }
    }

    if (state.supervisor?.decision === "escalate") {
      state.status = "escalated";
      state.customerFacingResponse = state.supervisor.summary;
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "escalated", "leased");
      return { runId, status: state.status, state };
    }

    if (!canReplan(state.budget)) {
      state.status = "failed";
      state.customerFacingResponse = "Unable to produce an acceptable proposal after review.";
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
      return { runId, status: state.status, state };
    }

    state.budget = incrementReplan(state.budget);
    state.replanAttempts = state.budget.replanAttempts;
    state.stage = "replanning";

    if (state.scenarioId === "supervisor_reject_fixture" && state.replanAttempts === 1) {
      state.triage = { ...state.triage!, serviceCode: "AC_DIAG", decisionSummary: "Corrected to AC diagnostic after supervisor rejection." };
    }

    const reproposal = await assembleServiceProposal(
      toolCtx,
      state.intake!,
      state.triage!,
      customer,
      new Date(state.referenceDateIso),
    );
    state = await persistToolAudits(client, scope.demoSessionId, runId, state, reproposal.audits);
    if (!reproposal.result.ok) {
      state.status = "failed";
      state.errors.push({
        code: reproposal.result.code,
        message: reproposal.result.message,
        at: new Date().toISOString(),
      });
      await updateWorkflowRun(client, runId, scope.demoSessionId, state, "failed", "leased");
      return { runId, status: state.status, state };
    }
    state.proposal = reproposal.result.proposal;
    await logAgentStep(client, scope.demoSessionId, runId, stepOrder++, "planner", "replanning", "Replanning after supervisor rejection.", {
      attempt: state.replanAttempts,
    });
  }

  state.status = "awaiting_confirmation";
  const failedGuard = await guardPortalProposalOrFail(client, scope.demoSessionId, runId, state);
  if (failedGuard) return failedGuard;
  await updateWorkflowRun(client, runId, scope.demoSessionId, state, "awaiting_confirmation", "leased");
  return { runId, status: state.status, state };
}

async function executeAgentPhase<T>(params: {
  client: DatabaseClient;
  toolCtx: ToolContext;
  state: BookingWorkflowState;
  runId: string;
  stepOrder: number;
  role: "planner" | "intake" | "triage" | "supervisor";
  userPrompt: string;
  schema: z.ZodType<T>;
  phase: string;
  onSuccess: (output: T, draft: BookingWorkflowState) => void;
}): Promise<BookingWorkflowState> {
  const def = getBookingAgentDefinition(params.role);
  const result = await runAgentToolLoop({
    role: params.role,
    model: def.model,
    systemPrompt: def.systemPrompt,
    userPrompt: params.userPrompt,
    outputSchema: params.schema,
    toolCtx: params.toolCtx,
    workflowRunId: params.state.runId,
    budget: params.state.budget,
    scenarioHint: params.state.scenarioId,
    maxOutputTokens: def.maxOutputTokens,
  });

  const next: BookingWorkflowState = {
    ...params.state,
    budget: result.budget,
    executionMode: result.executionMode,
    toolExecutionIds: [...params.state.toolExecutionIds],
  };
  for (const audit of result.toolAudits) {
    const id = await logToolExecution(params.client, params.toolCtx.demoSessionId, params.runId, audit);
    next.toolExecutionIds.push(id);
  }

  params.onSuccess(result.output, next);
  await logAgentStep(params.client, params.toolCtx.demoSessionId, params.runId, params.stepOrder, params.role, params.phase, summarizeAgent(params.role, result.output), {
    output: result.output,
    model: result.model,
    executionMode: result.executionMode,
    iterations: result.iterations,
    simulated: result.executionMode === "mock",
  });

  return next;
}

function summarizeAgent(role: string, output: unknown): string {
  if (output && typeof output === "object") {
    if ("decisionSummary" in output && typeof (output as { decisionSummary: string }).decisionSummary === "string") {
      return (output as { decisionSummary: string }).decisionSummary;
    }
    if ("summary" in output && typeof (output as { summary: string }).summary === "string") {
      return (output as { summary: string }).summary;
    }
    if ("objective" in output && typeof (output as { objective: string }).objective === "string") {
      return (output as { objective: string }).objective;
    }
    if ("clarificationMessage" in output) {
      return String((output as { clarificationMessage?: string }).clarificationMessage ?? "Clarification required");
    }
  }
  return `${role} step completed`;
}

function buildCustomerProposalMessage(state: BookingWorkflowState): string {
  const p = state.proposal;
  if (!p) return "Proposal prepared.";
  const price = (p.quotedPriceCents / 100).toFixed(2);
  return `Your ${p.serviceName ?? p.serviceCode} proposal is ready for confirmation (not booked yet): ${price} USD with ${p.technicianName ?? "an eligible technician"} on ${p.slotStart ? new Date(p.slotStart).toLocaleString("en-US", { timeZone: "America/Chicago" }) : "TBD"} (America/Chicago).`;
}

async function persistToolAudits(
  client: DatabaseClient,
  demoSessionId: string,
  runId: string,
  state: BookingWorkflowState,
  audits: ToolExecutionAudit[],
): Promise<BookingWorkflowState> {
  const next = { ...state, toolExecutionIds: [...state.toolExecutionIds] };
  for (const audit of audits) {
    const id = await logToolExecution(client, demoSessionId, runId, audit);
    next.toolExecutionIds.push(id);
  }
  return next;
}

async function loadRecentToolAudits(
  client: DatabaseClient,
  runId: string,
  demoSessionId: string,
): Promise<Array<{ toolName: string; resultJson: unknown; success: boolean }>> {
  const { data } = await client
    .from("tool_executions")
    .select("tool_name, result_json, success")
    .eq("workflow_run_id", runId)
    .eq("demo_session_id", demoSessionId);
  return (data ?? []).map((row) => ({
    toolName: row.tool_name,
    resultJson: (row.result_json as { payload?: unknown })?.payload,
    success: row.success,
  }));
}