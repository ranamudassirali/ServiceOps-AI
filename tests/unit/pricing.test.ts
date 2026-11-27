import { describe, expect, it } from "vitest";
import { calculateServiceQuotePure, quotesMatchApproved } from "@/lib/tools/logic/pricing";

describe("calculateServiceQuotePure", () => {
  const acDiag = {
    code: "AC_DIAG",
    name: "AC diagnostic visit",
    base_price_cents: 8900,
    requires_estimate: false,
  };

  it("returns approved catalogue price for normal urgency", () => {
    const quote = calculateServiceQuotePure(acDiag, "normal");
    expect(quote.totalCents).toBe(8900);
    expect(quote.requiresEstimate).toBe(false);
  });

  it("applies emergency surcharge", () => {
    const quote = calculateServiceQuotePure(acDiag, "emergency");
    expect(quote.surchargeCents).toBe(3500);
    expect(quote.totalCents).toBe(12400);
  });

  it("flags estimate-only services", () => {
    const quote = calculateServiceQuotePure(
      { ...acDiag, requires_estimate: true, name: "Complex repair" },
      "normal",
    );
    expect(quote.requiresEstimate).toBe(true);
    expect(quote.totalCents).toBe(0);
  });
});

describe("quotesMatchApproved", () => {
  it("requires exact cents match", () => {
    expect(quotesMatchApproved(8900, 8900)).toBe(true);
    expect(quotesMatchApproved(8901, 8900)).toBe(false);
  });
});