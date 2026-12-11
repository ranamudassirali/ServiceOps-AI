import type { BookingAgentRole } from "@/lib/agents/schemas";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import { extractRequestGrounding } from "@/lib/workflows/request-grounding";

const EMAIL_PATTERN = /[\w.+-]+@[\w.-]+\.\w{2,}/i;
const POSTAL_PATTERN = /\b\d{5}(?:-\d{4})?\b/;
const STREET_PATTERN = /\b\d+\s+[\w\s]+(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln)\b/i;
const SCHEDULE_PATTERN =
  /\b(morning|afternoon|evening|next week|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\b/i;
const SERVICE_INTENT_PATTERN =
  /\b(diagnostic|maintenance|repair|install|service|not\s+cooling|no\s+heat|broken|issue|problem|inspection|preventive|pm)\b/i;

/** Minimum tool-loop index (0-based) before forcing a structured-only turn when evidence is sufficient. */
export const MIN_TOOL_TURNS_BEFORE_STRUCTURED_ONLY = 2;

export function stableToolCallKey(toolName: string, rawArguments: string): string {
  try {
    const parsed = JSON.parse(rawArguments) as Record<string, unknown>;
    const sorted = Object.keys(parsed)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = parsed[key];
        return acc;
      }, {});
    return `${toolName}:${JSON.stringify(sorted)}`;
  } catch {
    return `${toolName}:${rawArguments.trim()}`;
  }
}

export function findPriorSuccessfulToolAudit(
  audits: ToolExecutionAudit[],
  toolName: string,
  rawArguments: string,
): ToolExecutionAudit | undefined {
  const key = stableToolCallKey(toolName, rawArguments);
  for (let i = audits.length - 1; i >= 0; i -= 1) {
    const audit = audits[i]!;
    if (!audit.success || audit.toolName !== toolName) continue;
    const priorKey = stableToolCallKey(toolName, JSON.stringify(audit.inputJson));
    if (priorKey === key) return audit;
  }
  return undefined;
}

export function repeatedIdenticalToolCallCount(
  audits: ToolExecutionAudit[],
  toolName: string,
  rawArguments: string,
): number {
  const key = stableToolCallKey(toolName, rawArguments);
  let count = 0;
  for (const audit of audits) {
    if (audit.toolName !== toolName) continue;
    const priorKey = stableToolCallKey(toolName, JSON.stringify(audit.inputJson));
    if (priorKey === key) count += 1;
  }
  return count;
}

export function buildCachedToolResultPayload(audit: ToolExecutionAudit): { ok: true; data: unknown } {
  return { ok: true, data: audit.resultJson };
}

function hasCustomerIdentityEvidence(customerRequest: string, toolAudits: ToolExecutionAudit[]): boolean {
  const findCustomerOk = toolAudits.some((a) => a.toolName === "findCustomer" && a.success);
  if (findCustomerOk) return true;
  const grounding = extractRequestGrounding(customerRequest, []);
  if (grounding.explicitCustomerEmail || grounding.explicitDemoCustomerNumber || grounding.demoAccountEmail) {
    return true;
  }
  return EMAIL_PATTERN.test(customerRequest);
}

function hasAddressEvidence(customerRequest: string, toolAudits: ToolExecutionAudit[]): boolean {
  const validateAreaOk = toolAudits.some((a) => a.toolName === "validateServiceArea" && a.success);
  if (validateAreaOk) return true;
  const grounding = extractRequestGrounding(customerRequest, []);
  if (grounding.requestsRegisteredAddress || grounding.demoAccountAddressLine1) return true;
  return STREET_PATTERN.test(customerRequest) && POSTAL_PATTERN.test(customerRequest);
}

function hasServiceIntentEvidence(customerRequest: string): boolean {
  return SERVICE_INTENT_PATTERN.test(customerRequest) && customerRequest.trim().length >= 24;
}

function hasScheduleEvidence(customerRequest: string): boolean {
  return SCHEDULE_PATTERN.test(customerRequest);
}

/** Evidence-based intake completeness — not tied to a single demo scenario. */
export function intakeEvidenceSufficient(
  customerRequest: string,
  toolAudits: ToolExecutionAudit[],
): boolean {
  return (
    hasCustomerIdentityEvidence(customerRequest, toolAudits) &&
    hasAddressEvidence(customerRequest, toolAudits) &&
    hasServiceIntentEvidence(customerRequest) &&
    hasScheduleEvidence(customerRequest)
  );
}

export function triageEvidenceSufficient(customerRequest: string, toolAudits: ToolExecutionAudit[]): boolean {
  const serviceVerified = toolAudits.some(
    (a) => (a.toolName === "getServiceDetails" || a.toolName === "listServiceCatalog") && a.success,
  );
  if (serviceVerified) return true;
  const grounding = extractRequestGrounding(customerRequest, []);
  return Boolean(grounding.explicitServiceCode || grounding.structuredServiceCode);
}

export function agentEvidenceSufficientForStructuredOutput(
  role: BookingAgentRole,
  customerRequest: string,
  toolAudits: ToolExecutionAudit[],
): boolean {
  switch (role) {
    case "intake":
      return intakeEvidenceSufficient(customerRequest, toolAudits);
    case "triage":
      return triageEvidenceSufficient(customerRequest, toolAudits);
    case "planner":
    case "supervisor":
      return toolAudits.length > 0;
    default:
      return false;
  }
}

export function shouldForceStructuredOnlyTurn(
  role: BookingAgentRole,
  iterationIndex: number,
  customerRequest: string,
  toolAudits: ToolExecutionAudit[],
): boolean {
  if (iterationIndex < MIN_TOOL_TURNS_BEFORE_STRUCTURED_ONLY) return false;
  if (role === "planner") return true;
  return agentEvidenceSufficientForStructuredOutput(role, customerRequest, toolAudits);
}

export function structuredOutputNudgeMessage(role: BookingAgentRole): string {
  switch (role) {
    case "intake":
      return (
        'Stop calling tools. Return ONLY one minified JSON intake object matching the schema. ' +
        'Use status "complete" when identity, problem, schedule, and address intent are satisfied. ' +
        "Omit the address field when the customer requested a registered/on-file address and you lack a complete street object."
      );
    case "triage":
      return (
        "Stop calling tools. Return ONLY one minified JSON triage object. " +
        "serviceCode must be an exact code from the catalogue list already provided or returned by tools."
      );
    case "supervisor":
      return "Stop calling tools. Return ONLY one minified JSON supervisor object for the current proposal.";
    default:
      return "Stop calling tools. Return ONLY one minified JSON object matching the required schema.";
  }
}

export function duplicateToolCallNudgeMessage(toolName: string): string {
  return (
    `You already called ${toolName} with the same inputs and received a result. ` +
    "Do not repeat that tool call. Continue with the final JSON response."
  );
}