import { describe, expect, it } from "vitest";
import {
  formatCatalogueForPrompt,
  resolveServiceCodeAgainstCatalog,
  type CompactServiceCatalogEntry,
} from "@/lib/workflows/service-catalog";

const SAMPLE: CompactServiceCatalogEntry[] = [
  {
    code: "AC_DIAG",
    name: "AC diagnostic visit",
    description: "Cooling system diagnostic",
    tier: "standard",
    skills: ["ac_diagnostic"],
    requiresEstimate: false,
  },
  {
    code: "HEAT_DIAG",
    name: "Heating diagnostic visit",
    description: "Heating diagnostic",
    tier: "standard",
    skills: ["heating_diagnostic"],
    requiresEstimate: false,
  },
];

describe("service catalogue grounding", () => {
  it("normalizes AC_DIAGNOSTIC to AC_DIAG", () => {
    const res = resolveServiceCodeAgainstCatalog("AC_DIAGNOSTIC", SAMPLE);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.code).toBe("AC_DIAG");
  });

  it("rejects UNVERIFIED placeholder", () => {
    const res = resolveServiceCodeAgainstCatalog("UNVERIFIED", SAMPLE);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("placeholder");
  });

  it("rejects unknown invention", () => {
    const res = resolveServiceCodeAgainstCatalog("FAKE_SERVICE", SAMPLE);
    expect(res.ok).toBe(false);
  });

  it("accepts valid catalogue code", () => {
    const res = resolveServiceCodeAgainstCatalog("AC_DIAG", SAMPLE);
    expect(res.ok).toBe(true);
  });

  it("formats compact catalogue lines", () => {
    const text = formatCatalogueForPrompt(SAMPLE);
    expect(text).toContain("AC_DIAG:");
    expect(text.split("\n")).toHaveLength(2);
  });
});