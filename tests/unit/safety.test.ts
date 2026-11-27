import { describe, expect, it } from "vitest";
import { classifySafetyConcern } from "@/lib/validation/safety";

describe("classifySafetyConcern", () => {
  it("escalates gas leak complaints", () => {
    const result = classifySafetyConcern("I smell gas near the furnace");
    expect(result.hazardous).toBe(true);
    expect(result.escalation).toBe("dispatch");
  });

  it("allows ordinary repair requests", () => {
    const result = classifySafetyConcern("AC not cooling upstairs");
    expect(result.hazardous).toBe(false);
  });
});