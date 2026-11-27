import type { IntakeOutput } from "@/lib/agents/schemas";

const MORNING_SEARCH_HOURS = 8;
export const RELATIVE_NEXT_WEEK_SEARCH_DAYS = 5;
/** Minimum whole days ahead to treat a request as “next week” (not tomorrow). */
export const NEXT_WEEK_MIN_DAYS = 6;

export type PreferenceCheckResult =
  | { ok: true }
  | { ok: false; code: "SCHEDULE_PREFERENCE"; message: string };

export function resolvePreferredWindow(
  intake: IntakeOutput,
  referenceDate: Date,
  dayOffset = 7,
): { from: Date; to: Date } {
  const pref = intake.preferredWindow?.dateIso;
  if (pref && !pref.startsWith("relative:")) {
    const from = atChicagoMorning(pref, 7);
    const to = new Date(from.getTime() + MORNING_SEARCH_HOURS * 3_600_000);
    return { from, to };
  }
  const from = atChicagoMorning(referenceDate, 7, dayOffset);
  const to = new Date(from.getTime() + MORNING_SEARCH_HOURS * 3_600_000);
  return { from, to };
}

export function relativeNextWeekDayOffsets(): number[] {
  return Array.from({ length: RELATIVE_NEXT_WEEK_SEARCH_DAYS }, (_, i) => 7 + i);
}

export function pickSlotForPreference<T extends { start: string; end: string }>(
  slots: T[],
  intake: IntakeOutput,
  referenceDateIso: string,
): T | null {
  if (!slots.length) return null;
  const morning = wantsMorning(intake);
  const ref = new Date(referenceDateIso);
  const minStart = daysAheadChicagoMorning(ref, NEXT_WEEK_MIN_DAYS, 7);

  const ranked = slots.filter((slot) => {
    const start = new Date(slot.start);
    if (isRelativeNextWeek(intake) && start < minStart) return false;
    if (morning && !isMorningInChicago(start)) return false;
    return true;
  });

  return ranked[0] ?? (morning ? null : slots[0] ?? null);
}

export function validateProposalAgainstPreferences(
  intake: IntakeOutput,
  slotStart: string,
  referenceDateIso: string,
): PreferenceCheckResult {
  const start = new Date(slotStart);
  const ref = new Date(referenceDateIso);

  if (isRelativeNextWeek(intake)) {
    const minStart = daysAheadChicagoMorning(ref, NEXT_WEEK_MIN_DAYS, 7);
    if (start < minStart) {
      return {
        ok: false,
        code: "SCHEDULE_PREFERENCE",
        message: "Proposed visit is before the customer’s requested next-week window.",
      };
    }
  }

  if (wantsMorning(intake) && !isMorningInChicago(start)) {
    return {
      ok: false,
      code: "SCHEDULE_PREFERENCE",
      message: "Proposed visit is outside the requested morning window (7:00–12:00 America/Chicago).",
    };
  }

  return { ok: true };
}

function isRelativeNextWeek(intake: IntakeOutput): boolean {
  const pref = intake.preferredWindow?.dateIso;
  return !pref || pref.startsWith("relative:");
}

function wantsMorning(intake: IntakeOutput): boolean {
  return (intake.preferredWindow?.timePreference ?? "").toLowerCase().includes("morning");
}

function isMorningInChicago(d: Date): boolean {
  const hour = chicagoHour(d);
  return hour >= 7 && hour < 12;
}

function chicagoHour(d: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      hour: "numeric",
      hour12: false,
    }).format(d),
  );
}

function atChicagoMorning(reference: Date | string, hour: number, dayOffset = 0): Date {
  const base = typeof reference === "string" ? new Date(`${reference}T12:00:00Z`) : new Date(reference);
  if (typeof reference === "string" && Number.isNaN(base.getTime())) {
    throw new Error(`Invalid preferred date: ${reference}`);
  }
  const anchor = new Date(base);
  anchor.setUTCDate(anchor.getUTCDate() + dayOffset);
  const label = anchor.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return new Date(`${label}T${String(hour).padStart(2, "0")}:00:00-06:00`);
}

function daysAheadChicagoMorning(reference: Date, days: number, hour: number): Date {
  return atChicagoMorning(reference, hour, days);
}