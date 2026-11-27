import { describe, expect, it } from "vitest";
import { intakeOutputSchema } from "@/lib/agents/schemas";
import {
  NEXT_WEEK_MIN_DAYS,
  pickSlotForPreference,
  resolvePreferredWindow,
  validateProposalAgainstPreferences,
} from "@/lib/workflows/scheduling-preference";

describe("scheduling preference", () => {
  const ref = new Date("2026-11-27T18:00:00.000Z");
  const intake = intakeOutputSchema.parse({
    status: "complete",
    customerRef: "customer1@demo-texascomfort.example",
    preferredWindow: { dateIso: "relative:next_week", timePreference: "morning" },
    missingFields: [],
  });

  it("searches at least one week ahead for relative next-week requests", () => {
    const { from } = resolvePreferredWindow(intake, ref, 7);
    const minDays = (from.getTime() - ref.getTime()) / (24 * 3_600_000);
    expect(minDays).toBeGreaterThanOrEqual(NEXT_WEEK_MIN_DAYS);
  });

  it("rejects tomorrow morning for next-week preference", () => {
    const tomorrowMorning = new Date(ref.getTime() + 24 * 3_600_000);
    const check = validateProposalAgainstPreferences(intake, tomorrowMorning.toISOString(), ref.toISOString());
    expect(check.ok).toBe(false);
  });

  it("prefers morning slots when available", () => {
    const morning = new Date("2026-12-04T14:00:00.000Z");
    const afternoon = new Date("2026-12-04T20:00:00.000Z");
    const pick = pickSlotForPreference(
      [
        { start: afternoon.toISOString(), end: new Date(afternoon.getTime() + 3_600_000).toISOString() },
        { start: morning.toISOString(), end: new Date(morning.getTime() + 3_600_000).toISOString() },
      ],
      intake,
      ref.toISOString(),
    );
    expect(pick?.start).toBe(morning.toISOString());
  });
});