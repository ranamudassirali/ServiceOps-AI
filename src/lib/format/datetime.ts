export const DALLAS_TIMEZONE = "America/Chicago" as const;

export function formatChicagoDateTime(iso?: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: DALLAS_TIMEZONE,
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatChicagoDate(iso?: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: DALLAS_TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}