import type { DatabaseClient } from "@/lib/db/client";

export type CustomerAppointmentAttention = {
  needsAttention: boolean;
  customerMessage?: string;
};

export async function loadCustomerAppointmentAttentionMap(
  client: DatabaseClient,
  demoSessionId: string,
  rows: Array<{
    id: string;
    technician_id: string;
    scheduled_start: string;
    scheduled_end: string;
    status: string;
  }>,
): Promise<Map<string, CustomerAppointmentAttention>> {
  const map = new Map<string, CustomerAppointmentAttention>();
  if (!rows.length) return map;

  const { data: disruptions } = await client
    .from("disruptions")
    .select("technician_id, unavailable_from, unavailable_until, status")
    .eq("demo_session_id", demoSessionId)
    .eq("status", "active");

  const activeDisruptions = disruptions ?? [];
  const now = Date.now();

  for (const appt of rows) {
    if (!["scheduled", "confirmed", "in_progress", "rescheduled"].includes(appt.status)) {
      map.set(appt.id, { needsAttention: false });
      continue;
    }

    const startMs = new Date(appt.scheduled_start).getTime();
    const endMs = new Date(appt.scheduled_end).getTime();

    const overlapsDisruption = activeDisruptions.some((d) => {
      if (d.technician_id !== appt.technician_id) return false;
      const from = new Date(d.unavailable_from).getTime();
      const until = d.unavailable_until ? new Date(d.unavailable_until).getTime() : now + 86_400_000 * 30;
      return startMs < until && endMs > from;
    });

    if (overlapsDisruption) {
      map.set(appt.id, {
        needsAttention: true,
        customerMessage:
          "Your service visit needs attention. The assigned technician may be unavailable, and the scheduled time or assignment may change.",
      });
      continue;
    }

    map.set(appt.id, { needsAttention: false });
  }

  return map;
}