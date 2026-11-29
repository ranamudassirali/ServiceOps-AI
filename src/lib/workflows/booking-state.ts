import type { PlannerPlan, IntakeOutput, TriageOutput, SupervisorOutput } from "@/lib/agents/schemas";
import type { LlmExecutionMode } from "@/lib/llm/types";
import type { WorkflowBudgetState } from "@/lib/llm/budget";
import type { DemoScenarioId } from "@/lib/workflows/demo-scenarios";
import type { SafetyClassification } from "@/lib/validation/safety";

export type BookingWorkflowStage =
  | "safety_precheck"
  | "planning"
  | "intake"
  | "clarification"
  | "triage"
  | "proposal_assembly"
  | "supervision"
  | "replanning"
  | "finalizing";

export type BookingWorkflowStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "awaiting_clarification"
  | "awaiting_confirmation"
  | "escalated";

export type ServiceProposal = {
  customerId: string;
  customerName?: string;
  serviceId: string;
  serviceCode: string;
  serviceName?: string;
  quotedPriceCents: number;
  technicianId?: string;
  technicianName?: string;
  slotStart?: string;
  slotEnd?: string;
  address: {
    line1: string;
    city: string;
    state: string;
    postalCode: string;
  };
  booked: boolean;
  awaitingCustomerConfirmation: boolean;
  appointmentId?: string;
};

export type ConfirmedBooking = {
  appointmentId: string;
  serviceRequestId?: string;
  approvalId?: string;
  notificationId?: string;
  confirmedAt: string;
  idempotencyKey: string;
};

export type BookingWorkflowState = {
  runId: string;
  demoSessionId: string;
  customerRequest: string;
  scenarioId: DemoScenarioId;
  executionMode: LlmExecutionMode;
  stage: BookingWorkflowStage;
  status: BookingWorkflowStatus;
  plan?: PlannerPlan;
  intake?: IntakeOutput;
  triage?: TriageOutput;
  safety?: SafetyClassification;
  missingInformation: string[];
  proposal?: ServiceProposal;
  booking?: ConfirmedBooking;
  supervisor?: SupervisorOutput;
  supervisorHistory: SupervisorOutput[];
  replanAttempts: number;
  clarificationQuestion?: string;
  clarificationResponse?: string;
  customerFacingResponse?: string;
  toolExecutionIds: string[];
  budget: WorkflowBudgetState;
  errors: Array<{
    code: string;
    message: string;
    at: string;
    parseDiagnostics?: import("@/lib/llm/parse-diagnostics").LlmParseDiagnostics;
  }>;
  referenceDateIso: string;
  /** Set when the customer self-service portal starts the workflow (demo identity cookie). */
  portalCustomerId?: string;
  bookingChannel?: "customer_portal" | "operations";
  structuredServiceCode?: string;
  businessError?: {
    code: string;
    message: string;
    existingAppointmentId?: string;
  };
  executionLease?: {
    ownerToken: string;
    fencingGeneration: number;
  };
};

export function createInitialBookingState(params: {
  runId: string;
  demoSessionId: string;
  customerRequest: string;
  scenarioId: DemoScenarioId;
  executionMode: LlmExecutionMode;
  referenceDateIso: string;
  portalCustomerId?: string;
  bookingChannel?: "customer_portal" | "operations";
  structuredServiceCode?: string;
}): BookingWorkflowState {
  return {
    runId: params.runId,
    demoSessionId: params.demoSessionId,
    customerRequest: params.customerRequest,
    portalCustomerId: params.portalCustomerId,
    bookingChannel: params.bookingChannel ?? "operations",
    structuredServiceCode: params.structuredServiceCode,
    scenarioId: params.scenarioId,
    executionMode: params.executionMode,
    stage: "safety_precheck",
    status: "running",
    missingInformation: [],
    supervisorHistory: [],
    replanAttempts: 0,
    toolExecutionIds: [],
    budget: { requestCount: 0, replanAttempts: 0, usageRecords: [] },
    errors: [],
    referenceDateIso: params.referenceDateIso,
  };
}