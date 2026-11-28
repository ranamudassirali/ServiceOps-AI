import { z } from "zod";
import type { DatabaseClient } from "@/lib/db/client";
import type { ToolContext } from "@/lib/tools/context";
import type { DisruptionRow, TechnicianRow } from "@/types/database";

export const reportDisruptionInputSchema = z.object({
  technicianId: z.string().uuid(),
  reason: z.string().min(3).max(500),
  unavailableFrom: z.string().datetime(),
  unavailableUntil: z.string().datetime().optional(),
  notes: z.string().max(1000).optional(),
});

export async function listEligibleTechniciansForDisruption(
  ctx: ToolContext,
): Promise<TechnicianRow[]> {
  const { data, error } = await ctx.client
    .from("technicians")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .in("status", ["active", "unavailable"])
    .order("employee_code");
  if (error) throw new Error(error.message);
  return (data ?? []) as TechnicianRow[];
}

export async function reportTechnicianDisruption(
  ctx: ToolContext,
  input: z.infer<typeof reportDisruptionInputSchema>,
): Promise<DisruptionRow> {
  const from = new Date(input.unavailableFrom);
  const until = input.unavailableUntil ? new Date(input.unavailableUntil) : null;

  const { data: existing } = await ctx.client
    .from("disruptions")
    .select("id")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("technician_id", input.technicianId)
    .eq("status", "active")
    .maybeSingle();

  if (existing) {
    throw new Error("ACTIVE_DISRUPTION_EXISTS");
  }

  const { data: disruption, error: disErr } = await ctx.client
    .from("disruptions")
    .insert({
      demo_session_id: ctx.demoSessionId,
      technician_id: input.technicianId,
      reason: input.reason,
      unavailable_from: from.toISOString(),
      unavailable_until: until?.toISOString() ?? null,
      status: "active",
      metadata_json: {
        notes: input.notes ?? null,
        reportedAt: new Date().toISOString(),
      },
    })
    .select("*")
    .single();
  if (disErr) throw new Error(disErr.message);

  await ctx.client
    .from("technicians")
    .update({ status: "unavailable", updated_at: new Date().toISOString() })
    .eq("id", input.technicianId)
    .eq("demo_session_id", ctx.demoSessionId);

  return disruption as DisruptionRow;
}

export async function loadMarcusRiveraPreset(client: DatabaseClient, demoSessionId: string): Promise<{
  technicianId: string;
  employeeCode: string;
  name: string;
}> {
  const { data: tech, error } = await client
    .from("technicians")
    .select("id, employee_code, full_name")
    .eq("demo_session_id", demoSessionId)
    .eq("employee_code", "TCH-07")
    .single();
  if (error || !tech) throw new Error("Marcus Rivera (TCH-07) not found in session seed.");
  return {
    technicianId: tech.id as string,
    employeeCode: tech.employee_code as string,
    name: tech.full_name as string,
  };
}

export function syntheticMarcusDisruptionWindow(reference = new Date()): {
  unavailableFrom: string;
  unavailableUntil: string;
} {
  const start = new Date(reference);
  start.setUTCHours(start.getUTCHours() + 1, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 14);
  return {
    unavailableFrom: start.toISOString(),
    unavailableUntil: end.toISOString(),
  };
}