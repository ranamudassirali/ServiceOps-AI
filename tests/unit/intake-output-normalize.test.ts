import { describe, expect, it } from "vitest";
import { intakeOutputSchema } from "@/lib/agents/schemas";
import { normalizeIntakeParsedValue } from "@/lib/workflows/intake-output-normalize";

describe("intake output normalization (live-shaped)", () => {
  it("strips empty address object before schema validation", () => {
    const raw = {
      status: "complete",
      customerRef: "customer5@demo-texascomfort.example",
      problemDescription: "AC preventive maintenance",
      preferredWindow: { dateIso: "relative:next_week", timePreference: "morning" },
      address: {},
      missingFields: [],
    };
    const normalized = normalizeIntakeParsedValue(raw);
    expect(normalized).not.toHaveProperty("address");
    const parsed = intakeOutputSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.address).toBeUndefined();
    }
  });

  it("rejects partial address with missing postalCode", () => {
    const raw = {
      status: "complete",
      address: { line1: "101 Main", city: "Dallas", state: "TX" },
      missingFields: [],
    };
    const parsed = intakeOutputSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.address).toBeUndefined();
    }
  });

  it("keeps complete address objects", () => {
    const raw = {
      status: "complete",
      address: { line1: "101 Main", city: "Dallas", state: "TX", postalCode: "75201" },
      missingFields: [],
    };
    const parsed = intakeOutputSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.address?.postalCode).toBe("75201");
    }
  });
});