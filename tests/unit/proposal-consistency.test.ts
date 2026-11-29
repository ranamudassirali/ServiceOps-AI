import { describe, expect, it } from "vitest";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";
import type { ServiceProposal } from "@/lib/workflows/booking-state";
import { validateProposalAgainstGrounding } from "@/lib/workflows/proposal-consistency";
import { extractRequestGrounding } from "@/lib/workflows/request-grounding";
import type { CustomerRow } from "@/types/database";

const catalog: CompactServiceCatalogEntry[] = [
  {
    code: "AC_PM",
    name: "AC preventive maintenance",
    description: "AC PM",
    tier: "standard",
    skills: [],
    requiresEstimate: false,
  },
];

const customer2: CustomerRow = {
  id: "22222222-2222-4222-8222-222222222222",
  demo_session_id: "s",
  external_ref: "CUST-002",
  full_name: "Demo Customer 2",
  email: "customer2@demo-texascomfort.example",
  phone: "+1-555-2002",
  address_line1: "102 Main Street",
  address_line2: null,
  city: "Dallas",
  state: "TX",
  postal_code: "75201",
  latitude: 32.78,
  longitude: -96.8,
  created_at: "",
  updated_at: "",
};

describe("proposal consistency validation", () => {
  it("rejects supervisor-accepted proposal when service code mismatches explicit request", () => {
    const request =
      "Demo Customer 2 needs AC preventive maintenance (AC_PM). Please schedule at my registered service address.";
    const grounding = extractRequestGrounding(request, catalog);
    const proposal: ServiceProposal = {
      customerId: customer2.id,
      serviceId: "svc",
      serviceCode: "AC_DIAG",
      quotedPriceCents: 8900,
      address: {
        line1: customer2.address_line1,
        city: customer2.city,
        state: customer2.state,
        postalCode: customer2.postal_code,
      },
      booked: false,
      awaitingCustomerConfirmation: true,
    };
    const result = validateProposalAgainstGrounding({
      proposal,
      grounding,
      customer: customer2,
      catalog,
      triage: {
        serviceCode: "AC_DIAG",
        urgency: "normal",
        priorityTier: "standard",
        requiredSkills: [],
        safetyFlags: [],
        decisionSummary: "test",
        policyKeys: [],
      },
      scenarioId: "generic",
      customerRequest: request,
      bookingChannel: "operations",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.findings.some((f) => f.code === "SERVICE_MISMATCH")).toBe(true);
    }
  });
});