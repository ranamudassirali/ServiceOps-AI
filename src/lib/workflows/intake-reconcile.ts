import type { IntakeOutput } from "@/lib/agents/schemas";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";

const EMAIL_PATTERN = /[\w.+-]+@demo-texascomfort\.example|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i;
const POSTAL_PATTERN = /\b\d{5}(?:-\d{4})?\b/;

export function buildClarificationMessage(missingFields: string[]): string {
  const parts: string[] = [];
  if (missingFields.includes("customerEmailOrPhone")) {
    parts.push("your email or phone number");
  }
  if (missingFields.includes("serviceAddress")) {
    parts.push("the full service street address, city, and ZIP code");
  }
  if (missingFields.includes("problemDescription")) {
    parts.push("what equipment or issue needs service");
  }
  if (missingFields.includes("preferredWindow")) {
    parts.push("when you would like the visit");
  }
  if (!parts.length) return "Please provide the missing details noted by intake.";
  return `To continue, please share ${parts.join("; ")}.`;
}

function extractProblemDescription(request: string): string | undefined {
  const m = request.match(/(?:ac|a\/c|air conditioning).{0,80}|not cooling[^.?\n]{0,60}/i);
  return m ? m[0].trim().slice(0, 200) : undefined;
}

export function reconcileIntakeOutput(
  output: IntakeOutput,
  customerRequest: string,
  toolAudits: ToolExecutionAudit[],
): IntakeOutput {
  const findCustomerOk = toolAudits.some((a) => a.toolName === "findCustomer" && a.success);
  const validateAreaOk = toolAudits.some((a) => a.toolName === "validateServiceArea" && a.success);
  const emailMatch = customerRequest.match(EMAIL_PATTERN);
  const hasPostal = Boolean(output.address?.postalCode) || POSTAL_PATTERN.test(customerRequest);
  const hasLine1 =
    Boolean(output.address?.line1) || /\d+\s+[\w\s]+(?:street|st|avenue|ave|road|rd|drive|dr)/i.test(customerRequest);
  const hasEmail = Boolean(output.customerRef || output.customerId) || findCustomerOk || Boolean(emailMatch);
  const hasAddress = (hasLine1 && hasPostal) || validateAreaOk;
  const hasProblem = Boolean(output.problemDescription) || /ac|heat|cooling|furnace|thermostat|diagnostic/i.test(customerRequest);

  if (output.status === "complete") {
    return {
      ...output,
      customerRef: output.customerRef ?? emailMatch?.[0],
      problemDescription: output.problemDescription ?? extractProblemDescription(customerRequest),
      missingFields: output.missingFields ?? [],
    };
  }

  const missing: string[] = [];
  if (!hasEmail) missing.push("customerEmailOrPhone");
  if (!hasAddress) missing.push("serviceAddress");
  if (!hasProblem) missing.push("problemDescription");

  if (!missing.length) {
    return {
      ...output,
      status: "complete",
      customerRef: output.customerRef ?? emailMatch?.[0],
      problemDescription: output.problemDescription ?? extractProblemDescription(customerRequest),
      missingFields: [],
    };
  }

  return {
    ...output,
    status: "needs_clarification",
    missingFields: missing,
    clarificationMessage: output.clarificationMessage?.trim()
      ? output.clarificationMessage
      : buildClarificationMessage(missing),
  };
}

export function intakeRequestLooksComplete(customerRequest: string): boolean {
  const email = EMAIL_PATTERN.test(customerRequest);
  const postal = POSTAL_PATTERN.test(customerRequest);
  const street = /\d+\s+[\w\s]+(?:street|st|avenue|ave|road|rd)/i.test(customerRequest);
  const problem = /ac|cooling|heat|diagnostic|furnace/i.test(customerRequest);
  return email && postal && street && problem;
}