import { describe, expect, it } from "vitest";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";
import type { ServiceProposal } from "@/lib/workflows/booking-state";
import { extractRequestGrounding, resolveGroundedCustomerEmail, resolveGroundedServiceCode } from "@/lib/workflows/request-grounding";
import { validateProposalAgainstGrounding } from "@/lib/workflows/proposal-consistency";
import type { CustomerRow } from "@/types/database";

const catalog: CompactServiceCatalogEntry[] = [
  { code: "AC_DIAG", name: "AC diagnostic visit", description: "", tier: "standard", skills: [], requiresEstimate: false },
  { code: "AC_PM", name: "AC preventive maintenance", description: "", tier: "standard", skills: [], requiresEstimate: false },
  { code: "DUCT_CLEAN", name: "Duct cleaning service", description: "", tier: "standard", skills: [], requiresEstimate: false },
];

const customer2: CustomerRow = {
  id: "22222222-2222-4222-8222-222222222222",
  demo_session_id: "s",
  external_ref: "CUST-002",
  full_name: "Demo Customer 2",
  email: "customer2@demo-texascomfort.example",
  phone: "555",
  address_line1: "102 Main Street",
  address_line2: null,
  city: "Dallas",
  state: "TX",
  postal_code: "75201",
  latitude: null,
  longitude: null,
  created_at: "",
  updated_at: "",
};

function proposal(overrides: Partial<ServiceProposal>): ServiceProposal {
  return {
    customerId: customer2.id,
    serviceId: "svc",
    serviceCode: "AC_PM",
    quotedPriceCents: 14900,
    address: {
      line1: customer2.address_line1,
      city: customer2.city,
      state: customer2.state,
      postalCode: customer2.postal_code,
    },
    booked: false,
    awaitingCustomerConfirmation: true,
    ...overrides,
  };
}

describe("live-shaped deterministic grounding", () => {
  it("resolves explicit customer email", () => {
    const g = extractRequestGrounding("customer2@demo-texascomfort.example AC_PM next week", catalog);
    expect(resolveGroundedCustomerEmail(g)).toBe("customer2@demo-texascomfort.example");
    expect(resolveGroundedServiceCode(g, catalog)).toBe("AC_PM");
  });

  it("resolves explicit customer name", () => {
    const g = extractRequestGrounding("Demo Customer 2 needs duct cleaning next week", catalog);
    expect(resolveGroundedCustomerEmail(g)).toBe("customer2@demo-texascomfort.example");
    expect(resolveGroundedServiceCode(g, catalog)).toBe("DUCT_CLEAN");
  });

  it("resolves exact catalogue service name", () => {
    const g = extractRequestGrounding(
      "customer1@demo-texascomfort.example — schedule AC preventive maintenance",
      catalog,
    );
    expect(resolveGroundedServiceCode(g, catalog)).toBe("AC_PM");
  });

  it("does not force a service code on ambiguous symptom-only requests", () => {
    const g = extractRequestGrounding("customer2@demo-texascomfort.example — it is warm upstairs", catalog);
    expect(resolveGroundedCustomerEmail(g)).toBe("customer2@demo-texascomfort.example");
    expect(resolveGroundedServiceCode(g, catalog)).toBeUndefined();
  });

  it("rejects agent-proposed wrong service code", () => {
    const request = "Demo Customer 2 needs AC preventive maintenance (AC_PM) at my registered service address.";
    const grounding = extractRequestGrounding(request, catalog);
    const result = validateProposalAgainstGrounding({
      proposal: proposal({ serviceCode: "AC_DIAG" }),
      grounding,
      customer: customer2,
      catalog,
      triage: {
        serviceCode: "AC_DIAG",
        urgency: "normal",
        priorityTier: "standard",
        requiredSkills: [],
        safetyFlags: [],
        decisionSummary: "live-shaped wrong code",
        policyKeys: [],
      },
      scenarioId: "generic",
      customerRequest: request,
      bookingChannel: "operations",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects agent-proposed wrong registered address", () => {
    const request =
      "Demo account context\nEmail: customer2@demo-texascomfort.example\nCustomer request:\nAC_PM at my registered address";
    const grounding = extractRequestGrounding(request, catalog, { structuredServiceCode: "AC_PM" });
    const result = validateProposalAgainstGrounding({
      proposal: proposal({
        address: { line1: "500 Other St", city: "Dallas", state: "TX", postalCode: "75201" },
      }),
      grounding,
      customer: customer2,
      catalog,
      triage: {
        serviceCode: "AC_PM",
        urgency: "normal",
        priorityTier: "standard",
        requiredSkills: [],
        safetyFlags: [],
        decisionSummary: "test",
        policyKeys: [],
      },
      scenarioId: "generic",
      customerRequest: request,
      bookingChannel: "customer_portal",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.findings.some((f) => f.code === "ADDRESS_MISMATCH")).toBe(true);
    }
  });

  it("rejects conflicting explicit service codes in prose", () => {
    const g = extractRequestGrounding(
      "customer2@demo-texascomfort.example please book AC_PM but supervisor also mentioned DUCT_CLEAN",
      catalog,
    );
    expect(resolveGroundedServiceCode(g, catalog)).toBe("AC_PM");
  });
});