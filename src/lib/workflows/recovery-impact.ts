import type { ToolContext } from "@/lib/tools/context";
import { findAffectedAppointments } from "@/lib/tools/logic/recovery";
import type { AffectedAppointmentContext } from "@/lib/tools/logic/recovery-strategies";
import type { AppointmentRow, ServiceRow } from "@/types/database";

export type ImpactSummary = {
  affectedCount: number;
  affectedCustomerIds: string[];
  scheduledValueAtRiskCents: number;
  inProgressCount: number;
  appointmentSummaries: Array<{
    id: string;
    customerName: string;
    serviceCode: string;
    scheduledStart: string;
    quotedPriceCents: number;
    status: string;
    urgency: "low" | "normal" | "high" | "emergency";
    requiresHuman: boolean;
  }>;
};

export async function loadAffectedAppointmentContext(
  ctx: ToolContext,
  params: {
    technicianId: string;
    unavailableFrom: Date;
    unavailableUntil: Date | null;
  },
): Promise<{ contexts: AffectedAppointmentContext[]; summary: ImpactSummary }> {
  const { data: appts, error } = await ctx.client
    .from("appointments")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("technician_id", params.technicianId);
  if (error) throw new Error(error.message);

  const affected = findAffectedAppointments(
    (appts ?? []) as AppointmentRow[],
    params.technicianId,
    params.unavailableFrom,
    params.unavailableUntil,
  );

  const serviceIds = [...new Set(affected.map((a) => a.service_id))];
  const customerIds = [...new Set(affected.map((a) => a.customer_id))];

  const [{ data: services }, { data: customers }] = await Promise.all([
    ctx.client.from("services").select("*").eq("demo_session_id", ctx.demoSessionId).in("id", serviceIds),
    ctx.client.from("customers").select("id, full_name").eq("demo_session_id", ctx.demoSessionId).in("id", customerIds),
  ]);

  const serviceById = new Map(((services ?? []) as ServiceRow[]).map((s) => [s.id, s]));
  const customerName = new Map((customers ?? []).map((c) => [c.id as string, c.full_name as string]));

  const contexts: AffectedAppointmentContext[] = [];
  let atRisk = 0;
  let inProgress = 0;

  for (const appt of affected) {
    const svc = serviceById.get(appt.service_id);
    if (!svc) continue;
    const requiresHuman = appt.status === "in_progress";
    if (requiresHuman) inProgress += 1;
    atRisk += appt.quoted_price_cents;
    const urgency =
      svc.priority_tier === "emergency"
        ? "emergency"
        : svc.priority_tier === "priority"
          ? "high"
          : "normal";
    contexts.push({
      appointment: appt,
      service: svc,
      customerName: customerName.get(appt.customer_id) ?? "Customer",
      urgency,
      requiresHuman,
    });
  }

  const summary: ImpactSummary = {
    affectedCount: contexts.length,
    affectedCustomerIds: customerIds,
    scheduledValueAtRiskCents: atRisk,
    inProgressCount: inProgress,
    appointmentSummaries: contexts.map((c) => ({
      id: c.appointment.id,
      customerName: c.customerName,
      serviceCode: c.service.code,
      scheduledStart: c.appointment.scheduled_start,
      quotedPriceCents: c.appointment.quoted_price_cents,
      status: c.appointment.status,
      urgency: c.urgency,
      requiresHuman: c.requiresHuman,
    })),
  };

  return { contexts, summary };
}