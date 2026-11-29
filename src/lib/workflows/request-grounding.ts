import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";

export type RequestGrounding = {
  explicitCustomerEmail?: string;
  explicitDemoCustomerNumber?: number;
  explicitServiceCode?: string;
  explicitServiceName?: string;
  requestsRegisteredAddress: boolean;
  structuredServiceCode?: string;
  demoAccountEmail?: string;
  demoAccountAddressLine1?: string;
};

const DEMO_EMAIL_RE = /customer(\d{1,2})@demo-texascomfort\.example/i;
const DEMO_NAME_RE = /\bdemo\s+customer\s+(\d{1,2})\b/i;
const CUSTOMER_N_RE = /\bcustomer\s+(\d{1,2})\b(?!\s*@)/i;
const SERVICE_CODE_RE = /\b([A-Z][A-Z0-9_]{2,24})\b/g;

const REGISTERED_ADDRESS_RE =
  /\bat\s+my\s+(?:registered\s+)?(?:service\s+)?address\b|registered\s+service\s+address|service\s+address:\s*\d/i;

export function parseDemoAccountContextBlock(customerRequest: string): {
  email?: string;
  addressLine1?: string;
  strippedRequest: string;
} {
  const lines = customerRequest.split("\n");
  let email: string | undefined;
  let addressLine1: string | undefined;
  const kept: string[] = [];
  let inBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("Demo account context")) {
      inBlock = true;
      continue;
    }
    if (inBlock && trimmed.startsWith("Customer request:")) {
      inBlock = false;
      continue;
    }
    if (inBlock) {
      const emailMatch = trimmed.match(/^Email:\s*(\S+@\S+)/i);
      if (emailMatch) email = emailMatch[1]!.toLowerCase();
      const addrMatch = trimmed.match(/^Service address:\s*(.+)$/i);
      if (addrMatch) {
        addressLine1 = addrMatch[1]!.split(",")[0]?.trim();
      }
      continue;
    }
    kept.push(line);
  }

  return { email, addressLine1, strippedRequest: kept.join("\n").trim() };
}

export function extractRequestGrounding(
  customerRequest: string,
  catalog: CompactServiceCatalogEntry[],
  options?: { structuredServiceCode?: string },
): RequestGrounding {
  const { email: demoAccountEmail, addressLine1: demoAccountAddressLine1, strippedRequest } =
    parseDemoAccountContextBlock(customerRequest);
  const text = strippedRequest.length ? strippedRequest : customerRequest;

  const emailMatch = text.match(DEMO_EMAIL_RE);
  const nameMatch = text.match(DEMO_NAME_RE) ?? text.match(CUSTOMER_N_RE);

  let explicitDemoCustomerNumber: number | undefined;
  if (nameMatch) {
    explicitDemoCustomerNumber = Number(nameMatch[1]);
  }

  const explicitCustomerEmail = emailMatch
    ? `customer${emailMatch[1]}@demo-texascomfort.example`.toLowerCase()
    : demoAccountEmail?.toLowerCase();

  const structuredServiceCode = options?.structuredServiceCode?.trim().toUpperCase();

  let explicitServiceCode = structuredServiceCode;
  const codesInCatalog = new Set(catalog.map((c) => c.code.toUpperCase()));

  if (!explicitServiceCode) {
    const matches = [...text.matchAll(SERVICE_CODE_RE)].map((m) => m[1]!.toUpperCase());
    explicitServiceCode = matches.find((c) => codesInCatalog.has(c));
  }

  let explicitServiceName: string | undefined;
  if (!explicitServiceCode) {
    const lowered = text.toLowerCase();
    const ranked = catalog
      .map((entry) => {
        const name = entry.name.toLowerCase();
        if (lowered.includes(name)) return { entry, score: name.length };
        const tokens = name.split(/\s+/).filter((t) => t.length > 3);
        const hit = tokens.filter((t) => lowered.includes(t)).length;
        return hit >= 2 ? { entry, score: hit } : null;
      })
      .filter((x): x is { entry: CompactServiceCatalogEntry; score: number } => x != null)
      .sort((a, b) => b.score - a.score);
    if (ranked[0] && ranked[0].score >= 2) {
      explicitServiceName = ranked[0].entry.name;
      explicitServiceCode = ranked[0].entry.code;
    }
  }

  const requestsRegisteredAddress =
    REGISTERED_ADDRESS_RE.test(text) ||
    Boolean(demoAccountEmail && /at\s+(?:my\s+)?address/i.test(text));

  return {
    explicitCustomerEmail,
    explicitDemoCustomerNumber,
    explicitServiceCode,
    explicitServiceName,
    requestsRegisteredAddress,
    structuredServiceCode,
    demoAccountEmail,
    demoAccountAddressLine1,
  };
}

export function groundingRequiresExplicitCustomer(grounding: RequestGrounding): boolean {
  return Boolean(grounding.explicitCustomerEmail || grounding.explicitDemoCustomerNumber || grounding.demoAccountEmail);
}

export function groundingRequiresExplicitService(grounding: RequestGrounding): boolean {
  return Boolean(grounding.structuredServiceCode || grounding.explicitServiceCode);
}

export function resolveGroundedCustomerEmail(grounding: RequestGrounding): string | undefined {
  if (grounding.explicitCustomerEmail) return grounding.explicitCustomerEmail;
  if (grounding.demoAccountEmail) return grounding.demoAccountEmail;
  if (grounding.explicitDemoCustomerNumber) {
    return `customer${grounding.explicitDemoCustomerNumber}@demo-texascomfort.example`;
  }
  return undefined;
}

export function resolveGroundedServiceCode(
  grounding: RequestGrounding,
  catalog: CompactServiceCatalogEntry[],
): string | undefined {
  const codes = new Set(catalog.map((c) => c.code.toUpperCase()));
  const candidate = grounding.structuredServiceCode ?? grounding.explicitServiceCode;
  if (candidate && codes.has(candidate.toUpperCase())) {
    return candidate.toUpperCase();
  }
  return undefined;
}

export function normalizeAddressKey(address: {
  line1: string;
  city: string;
  state: string;
  postalCode: string;
}): string {
  const line1 = address.line1.trim().toLowerCase().replace(/\s+/g, " ");
  const city = address.city.trim().toLowerCase();
  const state = address.state.trim().toUpperCase();
  const zip = address.postalCode.trim().slice(0, 5);
  return `${line1}|${city}|${state}|${zip}`;
}