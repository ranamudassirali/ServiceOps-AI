import { z } from "zod";
import { normalizeIntakeParsedValue } from "@/lib/workflows/intake-output-normalize";

export const plannerActionIdSchema = z.enum(["booking_standard", "clarify_first", "safety_review"]);

export type PlannerActionId = z.infer<typeof plannerActionIdSchema>;

/** Compact planner contract — short fields only; no execution-plan arrays. */
export const plannerPlanSchema = z.object({
  workflow: z.literal("booking_preparation"),
  actionId: plannerActionIdSchema.default("booking_standard"),
  objective: z.string().max(120),
  nextAgents: z.array(z.enum(["intake", "triage", "supervisor"])).min(1).max(3),
});

export type PlannerPlan = z.infer<typeof plannerPlanSchema>;

const addressSchema = z.object({
  line1: z.string(),
  line2: z.string().optional(),
  city: z.string(),
  state: z.string(),
  postalCode: z.string(),
});

const intakeOutputBaseSchema = z.object({
  status: z.enum(["complete", "needs_clarification"]),
  customerRef: z.string().optional(),
  customerId: z.string().uuid().optional(),
  problemDescription: z.string().optional(),
  preferredWindow: z
    .object({
      dateIso: z.string(),
      timePreference: z.string().optional(),
    })
    .optional(),
  address: addressSchema.optional(),
  missingFields: z.array(z.string()).default([]),
  clarificationMessage: z.string().optional(),
});

export const intakeOutputSchema = z.preprocess(
  normalizeIntakeParsedValue,
  intakeOutputBaseSchema,
);

export type IntakeOutput = z.infer<typeof intakeOutputSchema>;

export const triageOutputSchema = z.object({
  serviceCode: z.string().max(32),
  serviceId: z.string().uuid().optional(),
  urgency: z.enum(["low", "normal", "high", "emergency"]),
  priorityTier: z.enum(["standard", "priority", "emergency"]).default("standard"),
  requiredSkills: z.array(z.string().max(32)).max(6).default([]),
  safetyFlags: z.array(z.string().max(48)).max(4).default([]),
  decisionSummary: z.string().max(200),
  policyKeys: z.array(z.string().max(32)).max(4).default([]),
});

export type TriageOutput = z.infer<typeof triageOutputSchema>;

const supervisorFindingSchema = z.object({
  code: z.string().max(32),
  message: z.string().max(120),
});

export const supervisorOutputSchema = z.object({
  decision: z.enum(["accept", "reject", "escalate"]),
  summary: z.string().max(200),
  findings: z.array(supervisorFindingSchema).max(5),
  conflicts: z.array(z.string().max(80)).max(4).default([]),
  requiredCorrections: z.array(z.string().max(80)).max(4).default([]),
});

export type SupervisorOutput = z.infer<typeof supervisorOutputSchema>;

export const agentRoleSchema = z.enum(["planner", "intake", "triage", "supervisor"]);

export type BookingAgentRole = z.infer<typeof agentRoleSchema>;