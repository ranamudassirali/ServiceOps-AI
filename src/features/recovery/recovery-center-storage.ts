export const RECOVERY_SELECTED_DISRUPTION_STORAGE_KEY = "serviceops-recovery-selected-disruption-id";

export type ActiveDisruptionRef = { id: string };

/** Prefer a stored disruption id when still active; otherwise first active disruption. */
export function pickActiveDisruptionId(
  storedId: string | null | undefined,
  active: ActiveDisruptionRef[],
): string | null {
  if (storedId && active.some((d) => d.id === storedId)) return storedId;
  return active[0]?.id ?? null;
}

export function readSelectedDisruptionId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return sessionStorage.getItem(RECOVERY_SELECTED_DISRUPTION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeSelectedDisruptionId(disruptionId: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(RECOVERY_SELECTED_DISRUPTION_STORAGE_KEY, disruptionId);
  } catch {
    // ignore quota / privacy mode
  }
}