import type { TriageOutput } from "@/lib/agents/schemas";
import type { ServiceProposal } from "@/lib/workflows/booking-state";
import {
  groundingRequiresExplicitCustomer,
  normalizeAddressKey,
  resolveGroundedCustomerEmail,
  resolveGroundedServiceCode,
  type RequestGrounding,
} from "@/lib/workflows/request-grounding";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";
import type { CustomerRow } from "@/types/database";

export type ProposalConsistencyFinding = { code: string; message: string };

function requestHasExplicitStreet(request: string): boolean {
  const stripped = request.replace(/Demo account context[\s\S]*?Customer request:\n?/i, "");
  return /\b\d+\s+[\w\s]+(?:street|st|avenue|ave|road|rd|drive|dr|lane)\b/i.test(stripped);
}

export function validateProposalAgainstGrounding(params: {
  proposal: ServiceProposal;
  grounding: RequestGrounding;
  customer: CustomerRow;
  catalog: CompactServiceCatalogEntry[];
  triage: TriageOutput;
  scenarioId: string;
  customerRequest: string;
  bookingChannel?: "customer_portal" | "operations";
}): { ok: true } | { ok: false; findings: ProposalConsistencyFinding[] } {
  const findings: ProposalConsistencyFinding[] = [];
  const { proposal, grounding, customer, catalog, scenarioId } = params;

  if (groundingRequiresExplicitCustomer(grounding)) {
    const expectedEmail = resolveGroundedCustomerEmail(grounding);
    if (expectedEmail && customer.email.toLowerCase() !== expectedEmail.toLowerCase()) {
      findings.push({
        code: "CUSTOMER_MISMATCH",
        message: `Expected customer ${expectedEmail}, but proposal customer is ${customer.email}.`,
      });
    }
    if (proposal.customerId !== customer.id) {
      findings.push({
        code: "CUSTOMER_MISMATCH",
        message: "Proposal customer does not match grounded demo customer.",
      });
    }
  }

  const explicitService = resolveGroundedServiceCode(grounding, catalog);
  if (
    explicitService &&
    scenarioId !== "supervisor_reject_fixture" &&
    proposal.serviceCode.toUpperCase() !== explicitService
  ) {
    findings.push({
      code: "SERVICE_MISMATCH",
      message: `Request specified ${explicitService} but proposal is ${proposal.serviceCode}.`,
    });
  }

  const catalogEntry = catalog.find((c) => c.code === proposal.serviceCode);
  if (explicitService && catalogEntry?.requiresEstimate && proposal.quotedPriceCents > 0) {
    findings.push({
      code: "PRICE_MISMATCH",
      message: `${proposal.serviceCode} requires an estimate — proposal must not show a fixed catalogue price.`,
    });
  }

  const registeredKey = normalizeAddressKey({
    line1: customer.address_line1,
    city: customer.city,
    state: customer.state,
    postalCode: customer.postal_code,
  });
  const proposalKey = normalizeAddressKey({
    line1: proposal.address.line1,
    city: proposal.address.city,
    state: proposal.address.state,
    postalCode: proposal.address.postalCode,
  });

  const mustUseRegistered =
    params.bookingChannel === "customer_portal" ||
    grounding.requestsRegisteredAddress ||
    (Boolean(grounding.demoAccountEmail) && !requestHasExplicitStreet(params.customerRequest));

  if (mustUseRegistered && registeredKey !== proposalKey) {
    findings.push({
      code: "ADDRESS_MISMATCH",
      message: "Proposal service address does not match the customer's registered address.",
    });
  }

  return findings.length ? { ok: false, findings } : { ok: true };
}