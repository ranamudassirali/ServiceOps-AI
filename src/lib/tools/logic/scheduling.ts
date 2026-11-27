import type { AppointmentRow, TechnicianShiftRow, TechnicianSkillRow } from "@/types/database";

const ACTIVE_APPOINTMENT_STATUSES = new Set([
  "scheduled",
  "confirmed",
  "in_progress",
]);

export function technicianHasSkills(
  skills: TechnicianSkillRow[],
  required: string[],
): boolean {
  if (required.length === 0) return true;
  const codes = new Set(skills.map((s) => s.skill_code));
  return required.every((r) => codes.has(r));
}

export function parseLocalTimeOnDate(isoUtc: string, timeLocal: string): Date {
  const d = new Date(isoUtc);
  const [h, m, s] = timeLocal.split(":").map(Number);
  const chicago = new Date(
    d.toLocaleString("en-US", { timeZone: "America/Chicago" }),
  );
  chicago.setHours(h, m, s ?? 0, 0);
  return chicago;
}

export function slotWithinShift(
  slotStart: Date,
  slotEnd: Date,
  shifts: TechnicianShiftRow[],
  timezone = "America/Chicago",
): boolean {
  const day = new Date(
    slotStart.toLocaleString("en-US", { timeZone: timezone }),
  ).getDay();

  const dayShifts = shifts.filter((s) => s.day_of_week === day);
  if (dayShifts.length === 0) return false;

  const startParts = slotStart
    .toLocaleTimeString("en-US", { timeZone: timezone, hour12: false })
    .slice(0, 8);
  const endParts = slotEnd
    .toLocaleTimeString("en-US", { timeZone: timezone, hour12: false })
    .slice(0, 8);

  return dayShifts.some((shift) => {
    return startParts >= shift.shift_start_local && endParts <= shift.shift_end_local;
  });
}

export function appointmentsOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function hasSchedulingConflict(
  slotStart: Date,
  slotEnd: Date,
  existing: Pick<AppointmentRow, "scheduled_start" | "scheduled_end" | "status">[],
  excludeAppointmentId?: string,
): boolean {
  return existing.some((appt) => {
    if (excludeAppointmentId && "id" in appt && appt.id === excludeAppointmentId) {
      return false;
    }
    if (!ACTIVE_APPOINTMENT_STATUSES.has(appt.status)) return false;
    return appointmentsOverlap(
      slotStart,
      slotEnd,
      new Date(appt.scheduled_start),
      new Date(appt.scheduled_end),
    );
  });
}

export function rankTechniciansByScore(
  technicianIds: string[],
  scores: Record<string, number>,
): string[] {
  return [...technicianIds].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0));
}