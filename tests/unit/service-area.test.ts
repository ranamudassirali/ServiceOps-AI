import { describe, expect, it } from "vitest";
import {
  defaultTexasComfortServiceArea,
  validateServiceAreaPure,
} from "@/lib/tools/logic/service-area";

describe("validateServiceAreaPure", () => {
  const area = defaultTexasComfortServiceArea();

  it("accepts Dallas zip prefix", () => {
    const result = validateServiceAreaPure(
      { line1: "1 Main", city: "Dallas", state: "TX", postalCode: "75201" },
      area,
    );
    expect(result.inArea).toBe(true);
  });

  it("rejects unknown zip without coordinates", () => {
    const result = validateServiceAreaPure(
      { line1: "1 Main", city: "Houston", state: "TX", postalCode: "77001" },
      area,
    );
    expect(result.inArea).toBe(false);
  });
});