import type { PlannerActionId, PlannerPlan } from "@/lib/agents/schemas";

/** Predefined planner actions — keep live JSON under ~400 bytes. */
export const PLANNER_ACTION_IDS = [
  "booking_standard",
  "clarify_first",
  "safety_review",
] as const satisfies readonly PlannerActionId[];

export const DEFAULT_PLANNER_NEXT_AGENTS = ["intake", "triage", "supervisor"] as const;

export function defaultPlannerPlan(actionId: PlannerActionId = "booking_standard", objective?: string): PlannerPlan {
  return {
    workflow: "booking_preparation",
    actionId,
    objective: objective ?? "Prepare validated booking proposal",
    nextAgents: [...DEFAULT_PLANNER_NEXT_AGENTS],
  };
}

export const PLANNER_JSON_EXAMPLE = `{"workflow":"booking_preparation","actionId":"booking_standard","objective":"AC diagnostic visit","nextAgents":["intake","triage","supervisor"]}`;