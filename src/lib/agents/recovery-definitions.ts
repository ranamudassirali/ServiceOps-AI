import { getModelNames } from "@/lib/llm/client";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import type { RecoveryAgentRole } from "@/lib/agents/recovery-schemas";
import {
  IMPACT_ANALYSIS_JSON_EXAMPLE,
  RECOVERY_PLANNER_JSON_EXAMPLE,
  RECOVERY_SUPERVISOR_JSON_EXAMPLE,
} from "@/lib/agents/recovery-compact";

const COMPACT_JSON_RULES =
  "Output exactly one minified JSON object. No markdown, no prose, no code fences. Keep every string short.";

export function getRecoveryAgentDefinition(role: RecoveryAgentRole): {
  role: RecoveryAgentRole;
  model: string;
  maxOutputTokens: number;
  systemPrompt: string;
} {
  const models = getModelNames();
  const model =
    role === "recovery_planner" || role === "recovery_supervisor" ? models.reasoning : models.fast;
  const maxOutputTokens =
    role === "recovery_planner"
      ? WORKFLOW_LLM_LIMITS.recoveryPlannerMaxOutputTokens
      : role === "recovery_supervisor"
        ? WORKFLOW_LLM_LIMITS.recoverySupervisorMaxOutputTokens
        : WORKFLOW_LLM_LIMITS.recoveryImpactMaxOutputTokens;

  const prompts: Record<RecoveryAgentRole, string> = {
    impact_analysis: `Texas Comfort HVAC Impact Analysis. ${COMPACT_JSON_RULES}
Summarize operational risks from supplied counts only. Do not repeat appointment IDs or dollar amounts from the user message.
Required keys: riskSummary (<=220 chars), prioritizationNotes (max 3 short strings).
Example: ${IMPACT_ANALYSIS_JSON_EXAMPLE}`,
    recovery_planner: `Texas Comfort Recovery Planner. ${COMPACT_JSON_RULES}
Choose one recommendedStrategyId from the user message strategy ids only. Do not invent metrics.
Example: ${RECOVERY_PLANNER_JSON_EXAMPLE}`,
    recovery_supervisor: `Texas Comfort Recovery Supervisor. ${COMPACT_JSON_RULES}
Narrate deterministic validation; decision accept only when validationPassed is true.
Example: ${RECOVERY_SUPERVISOR_JSON_EXAMPLE}`,
  };

  return { role, model, maxOutputTokens, systemPrompt: prompts[role] };
}

export function compactStructuredRetryPromptForRecovery(role: RecoveryAgentRole): string {
  if (role === "impact_analysis") {
    return `STOP. Return ONLY minified JSON under 280 bytes. Example: ${IMPACT_ANALYSIS_JSON_EXAMPLE}`;
  }
  if (role === "recovery_planner") {
    return `STOP. Return ONLY minified JSON. Example: ${RECOVERY_PLANNER_JSON_EXAMPLE}`;
  }
  return `STOP. Return ONLY minified JSON. Example: ${RECOVERY_SUPERVISOR_JSON_EXAMPLE}`;
}