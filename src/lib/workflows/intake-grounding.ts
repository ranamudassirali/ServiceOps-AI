import type { IntakeOutput } from "@/lib/agents/schemas";
import { findCustomer } from "@/lib/tools/customers";
import type { ToolContext } from "@/lib/tools/context";
import type { CustomerRow } from "@/types/database";
import {
  extractRequestGrounding,
  parseDemoAccountContextBlock,
  resolveGroundedCustomerEmail,
  type RequestGrounding,
} from "@/lib/workflows/request-grounding";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";

export type IntakeGroundingResult =
  | { ok: true; intake: IntakeOutput; customer: CustomerRow | null; grounding: RequestGrounding }
  | { ok: false; intake: IntakeOutput; clarificationMessage: string };

function customerAddressJson(customer: CustomerRow) {
  return {
    line1: customer.address_line1,
    line2: customer.address_line2 ?? undefined,
    city: customer.city,
    state: customer.state,
    postalCode: customer.postal_code,
  };
}

export async function applyIntakeGrounding(params: {
  ctx: ToolContext;
  intake: IntakeOutput;
  customerRequest: string;
  catalog: CompactServiceCatalogEntry[];
  portalCustomerId?: string;
  bookingChannel?: "customer_portal" | "operations";
  structuredServiceCode?: string;
}): Promise<IntakeGroundingResult> {
  const grounding = extractRequestGrounding(params.customerRequest, params.catalog, {
    structuredServiceCode: params.structuredServiceCode,
  });

  let customer: CustomerRow | null = null;

  if (params.bookingChannel === "customer_portal" && params.portalCustomerId) {
    const res = await findCustomer(params.ctx, { customerId: params.portalCustomerId });
    if (res.ok && res.data) customer = res.data;
  }

  if (
    params.bookingChannel === "customer_portal" &&
    params.portalCustomerId &&
    customer
  ) {
    const groundedEmail = resolveGroundedCustomerEmail(grounding);
    if (groundedEmail && groundedEmail.toLowerCase() !== customer.email.toLowerCase()) {
      return {
        ok: false,
        intake: params.intake,
        clarificationMessage:
          "The request could not be matched to your selected demo profile. Please verify the customer details or switch profiles.",
      };
    }
  }

  if (!customer) {
    const email = resolveGroundedCustomerEmail(grounding);
    if (email) {
      const res = await findCustomer(params.ctx, { email });
      if (res.ok && res.data) customer = res.data;
    }
  }

  if (!customer && params.bookingChannel !== "customer_portal") {
    const number = grounding.explicitDemoCustomerNumber;
    if (number) {
      const email = `customer${number}@demo-texascomfort.example`;
      const res = await findCustomer(params.ctx, { email });
      if (res.ok && res.data) customer = res.data;
    }
  }

  if (
    params.bookingChannel === "customer_portal" &&
    params.portalCustomerId &&
    customer &&
    customer.id !== params.portalCustomerId
  ) {
    return {
      ok: false,
      intake: params.intake,
      clarificationMessage:
        "The request could not be matched to your selected demo profile. Please verify the customer details or switch profiles.",
    };
  }

  if (
    params.bookingChannel === "operations" &&
    grounding.explicitDemoCustomerNumber &&
    grounding.explicitCustomerEmail &&
    grounding.explicitCustomerEmail !==
      `customer${grounding.explicitDemoCustomerNumber}@demo-texascomfort.example`
  ) {
    return {
      ok: false,
      intake: params.intake,
      clarificationMessage:
        "We found conflicting customer identifiers in the request. Please specify one demo customer (name or email).",
    };
  }

  if (!customer && (grounding.explicitDemoCustomerNumber || grounding.explicitCustomerEmail)) {
    return {
      ok: false,
      intake: params.intake,
      clarificationMessage:
        "We could not find that demo customer in this session. Please provide a valid @demo-texascomfort.example email or Demo Customer number.",
    };
  }

  if (!customer) {
    return { ok: true, intake: params.intake, customer: null, grounding };
  }

  const { strippedRequest } = parseDemoAccountContextBlock(params.customerRequest);
  const hasExplicitStreet = /\b\d+\s+[\w\s]+(?:street|st|avenue|ave|road|rd|drive|dr|lane)\b/i.test(
    strippedRequest,
  );
  const useRegistered =
    params.bookingChannel === "customer_portal" ||
    grounding.requestsRegisteredAddress ||
    !hasExplicitStreet;

  const citesRegisteredStreet =
    hasExplicitStreet &&
    strippedRequest.toLowerCase().includes(customer.address_line1.toLowerCase());

  if (!useRegistered && !params.intake.address && !citesRegisteredStreet) {
    return {
      ok: false,
      intake: params.intake,
      clarificationMessage:
        "Please provide the full service street address (line1, city, state, and postal code) for this visit.",
    };
  }

  const address =
    useRegistered || citesRegisteredStreet
      ? customerAddressJson(customer)
      : params.intake.address!;

  const intake: IntakeOutput = {
    ...params.intake,
    status: params.intake.status === "needs_clarification" ? "complete" : params.intake.status,
    customerRef: customer.email,
    customerId: customer.id,
    address,
    missingFields: params.intake.status === "needs_clarification" ? [] : params.intake.missingFields,
    clarificationMessage: undefined,
  };

  return { ok: true, intake, customer, grounding };
}