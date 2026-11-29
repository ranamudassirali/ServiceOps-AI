import { describe, expect, it } from "vitest";
import type { CompactServiceCatalogEntry } from "@/lib/tools/service-catalog";
import {
  extractRequestGrounding,
  resolveGroundedCustomerEmail,
  resolveGroundedServiceCode,
} from "@/lib/workflows/request-grounding";

const catalog: CompactServiceCatalogEntry[] = [
  {
    code: "AC_DIAG",
    name: "AC diagnostic visit",
    description: "AC diagnostic",
    tier: "standard",
    skills: ["ac_diagnostic"],
    requiresEstimate: false,
  },
  {
    code: "AC_PM",
    name: "AC preventive maintenance",
    description: "AC PM",
    tier: "standard",
    skills: ["ac_maintenance"],
    requiresEstimate: false,
  },
  {
    code: "DUCT_CLEAN",
    name: "Duct cleaning service",
    description: "Duct cleaning",
    tier: "standard",
    skills: ["duct"],
    requiresEstimate: false,
  },
];

describe("request grounding", () => {
  it("resolves Demo Customer 2 by name without defaulting to customer1", () => {
    const grounding = extractRequestGrounding(
      "Demo Customer 2 needs AC preventive maintenance. Please find the next available qualified technician.",
      catalog,
    );
    expect(resolveGroundedCustomerEmail(grounding)).toBe("customer2@demo-texascomfort.example");
    expect(resolveGroundedServiceCode(grounding, catalog)).toBe("AC_PM");
  });

  it("honours explicit service codes in operations requests", () => {
    const grounding = extractRequestGrounding(
      "customer2@demo-texascomfort.example — schedule AC_PM next week morning",
      catalog,
    );
    expect(resolveGroundedServiceCode(grounding, catalog)).toBe("AC_PM");
  });

  it("maps duct cleaning catalogue name to DUCT_CLEAN", () => {
    const grounding = extractRequestGrounding(
      "customer1@demo-texascomfort.example at 101 Main Street Dallas TX 75201 — duct cleaning service",
      catalog,
    );
    expect(resolveGroundedServiceCode(grounding, catalog)).toBe("DUCT_CLEAN");
  });

  it("uses server-validated structured service code when provided", () => {
    const grounding = extractRequestGrounding("My AC is warm upstairs.", catalog, {
      structuredServiceCode: "AC_PM",
    });
    expect(resolveGroundedServiceCode(grounding, catalog)).toBe("AC_PM");
  });
});