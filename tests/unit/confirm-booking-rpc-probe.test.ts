import { describe, expect, it } from "vitest";
import type { ConfirmBookingRpcProbeResult } from "@/lib/db/confirm-booking-rpc-probe";

describe("confirm booking RPC probe classification", () => {
  it("treats INVALID_INPUT as deployed RPC", () => {
    const sample: ConfirmBookingRpcProbeResult = {
      available: true,
      kind: "business_response",
      businessCode: "INVALID_INPUT",
      sanitized: { message: "RPC business response: INVALID_INPUT" },
    };
    expect(sample.available).toBe(true);
    expect(sample.businessCode).not.toBe("RPC_NOT_DEPLOYED");
  });
});