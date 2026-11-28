import { z } from "zod";

export const recoveryStrategyIdSchema = z.enum(["customer_first", "revenue_first", "efficiency_first"]);

/** LLM output — counts and IDs are merged in orchestration from deterministic tools. */
export const impactAnalysisLlmOutputSchema = z.object({
  riskSummary: z.string().max(220),
  prioritizationNotes: z.array(z.string().max(100)).max(3),
});

export const impactAnalysisOutputSchema = impactAnalysisLlmOutputSchema.extend({
  inProgressJobsFlagged: z.number().int().nonnegative(),
  groundedAppointmentCount: z.number().int().nonnegative(),
});

export type ImpactAnalysisOutput = z.infer<typeof impactAnalysisOutputSchema>;

export const recoveryPlannerLlmOutputSchema = z.object({
  recommendedStrategyId: recoveryStrategyIdSchema,
  rationale: z.string().max(200),
  tradeoffs: z.array(z.string().max(100)).max(3),
  unresolvedRisks: z.array(z.string().max(100)).max(3).default([]),
});

export const recoveryPlannerOutputSchema = recoveryPlannerLlmOutputSchema.extend({
  strategiesConverged: z.boolean().default(false),
  metricsUsed: z.object({
    preservedCents: z.number().int().nonnegative(),
    averageDelayMinutes: z.number().int().nonnegative(),
    unresolvedCount: z.number().int().nonnegative(),
  }),
});

export type RecoveryPlannerOutput = z.infer<typeof recoveryPlannerOutputSchema>;

export const recoverySupervisorLlmOutputSchema = z.object({
  decision: z.enum(["accept", "reject"]),
  summary: z.string().max(180),
  findings: z
    .array(
      z.object({
        code: z.string().max(24),
        message: z.string().max(100),
      }),
    )
    .max(4),
});

export type RecoverySupervisorLlmOutput = z.infer<typeof recoverySupervisorLlmOutputSchema>;

export type RecoveryAgentRole = "impact_analysis" | "recovery_planner" | "recovery_supervisor";