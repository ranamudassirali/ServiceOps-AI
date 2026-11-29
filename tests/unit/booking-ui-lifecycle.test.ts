import { describe, expect, it } from "vitest";
import {
  canSubmitNewRequest,
  canRunBookingPreparation,
  deriveBookingUiPhase,
  isBookingFormLocked,
} from "@/lib/booking-ui/lifecycle";

describe("booking UI lifecycle", () => {
  it("idle when no workflow", () => {
    expect(deriveBookingUiPhase(null, null, false)).toBe("idle");
  });

  it("processing while in flight", () => {
    expect(deriveBookingUiPhase({ status: "running" }, null, true)).toBe("processing");
    expect(deriveBookingUiPhase({ status: "running" }, null, false)).toBe("processing");
  });

  it("completed after successful confirm even if workflow row still awaiting", () => {
    expect(
      deriveBookingUiPhase({ status: "awaiting_confirmation" }, { ok: true, status: "completed" }, false),
    ).toBe("completed");
  });

  it("locks form during proposal and completed phases", () => {
    expect(isBookingFormLocked("awaiting_confirmation")).toBe(true);
    expect(isBookingFormLocked("completed")).toBe(true);
    expect(isBookingFormLocked("idle")).toBe(false);
    expect(isBookingFormLocked("declined")).toBe(false);
  });

  it("submit disabled without customer or request", () => {
    expect(canSubmitNewRequest("idle", false, true)).toBe(false);
    expect(canSubmitNewRequest("idle", true, false)).toBe(false);
    expect(canSubmitNewRequest("idle", true, true)).toBe(true);
    expect(canSubmitNewRequest("awaiting_confirmation", true, true)).toBe(false);
  });

  it("operations run disabled during active workflow phases", () => {
    expect(canRunBookingPreparation("idle", true, true)).toBe(true);
    expect(canRunBookingPreparation("awaiting_confirmation", true, true)).toBe(false);
    expect(canRunBookingPreparation("declined", true, true)).toBe(true);
  });
});