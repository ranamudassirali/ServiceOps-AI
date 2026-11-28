import { getModelNames } from "@/lib/llm/client";
import { WORKFLOW_LLM_LIMITS } from "@/lib/llm/types";
import type { BookingAgentRole } from "@/lib/agents/schemas";
import { PLANNER_JSON_EXAMPLE } from "@/lib/agents/planner-compact";

export type AgentDefinition = {
  role: BookingAgentRole;
  model: string;
  maxOutputTokens: number;
  systemPrompt: string;
};

const COMPACT_JSON_RULES = `Output exactly one minified JSON object. No markdown, no prose, no code fences. Keep every string short.`;

export function getBookingAgentDefinition(role: BookingAgentRole): AgentDefinition {
  const models = getModelNames();
  const model = role === "planner" || role === "supervisor" ? models.reasoning : models.fast;
  const maxOutputTokens =
    role === "planner"
      ? WORKFLOW_LLM_LIMITS.plannerMaxOutputTokens
      : role === "supervisor"
        ? WORKFLOW_LLM_LIMITS.supervisorMaxOutputTokens
        : role === "intake"
          ? WORKFLOW_LLM_LIMITS.intakeMaxOutputTokens
          : WORKFLOW_LLM_LIMITS.triageMaxOutputTokens;

  const prompts: Record<BookingAgentRole, string> = {
    planner: `Texas Comfort HVAC Planner. ${COMPACT_JSON_RULES}
actionId: booking_standard | clarify_first | safety_review
nextAgents must be subset of intake, triage, supervisor (usually all three).
Example: ${PLANNER_JSON_EXAMPLE}`,
    intake: `Texas Comfort Intake agent. ${COMPACT_JSON_RULES}
Extract customer, address, problem, schedule. Call findCustomer with {email} and validateServiceArea with address {line1,city,state,postalCode}.
If email, street address, ZIP, and problem are present, return status "complete" — do not request clarification.
If something is truly missing, set missingFields and a specific clarificationMessage naming only those fields.`,
    triage: `Texas Comfort Triage agent. ${COMPACT_JSON_RULES}
serviceCode MUST be an exact code from the session catalogue list provided in the user message. Never use UNVERIFIED or invented codes.
Pick urgency and brief decisionSummary (<=200 chars). Use listServiceCatalog or getServiceDetails to verify a code when unsure.`,
    supervisor: `Texas Comfort Supervisor. ${COMPACT_JSON_RULES}
decision: accept|reject|escalate. Keep findings <=5 entries with short codes/messages.
Before accept, call validateBooking with exact proposal UUIDs and ISO slotStart/slotEnd from the user message; set customerConfirmed false until customer confirms later.`,
  };

  return { role, model, maxOutputTokens, systemPrompt: prompts[role] };
}

export function compactStructuredRetryPrompt(role: BookingAgentRole): string {
  if (role === "planner") {
    return `STOP. Prior reply was too long or invalid. Return ONLY minified JSON under 350 bytes matching: ${PLANNER_JSON_EXAMPLE}`;
  }
  return `STOP. Prior reply was too long or invalid. Return ONLY one minified JSON object for the ${role} schema. No tools unless required. Max 200 chars per text field.`;
}