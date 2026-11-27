import { calculateBusinessImpactInputSchema } from "@/lib/validation/tools";
import { calculateImpactFromAssignments, type RecoveryPlanPayload } from "@/lib/tools/logic/recovery";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { AppointmentRow } from "@/types/database";

export async function calculateBusinessImpact(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<ReturnType<typeof calculateImpactFromAssignments>>> {
  const parsed = calculateBusinessImpactInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  let planId = parsed.data.recoveryPlanId;
  if (!planId && parsed.data.disruptionId) {
    const { data } = await ctx.client
      .from("recovery_plans")
      .select("id")
      .eq("disruption_id", parsed.data.disruptionId)
      .eq("demo_session_id", ctx.demoSessionId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    planId = data?.id;
  }
  if (!planId) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Recovery plan not found." }] };
  }

  const { data: plan, error } = await ctx.client
    .from("recovery_plans")
    .select("plan_json")
    .eq("id", planId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (error || !plan) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Recovery plan not found." }] };
  }

  const payload = plan.plan_json as RecoveryPlanPayload;
  const ids = (payload.assignments ?? []).map((a) => a.appointmentId);
  const { data: appts } = await ctx.client
    .from("appointments")
    .select("id, quoted_price_cents")
    .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);

  const impact = calculateImpactFromAssignments(
    (appts ?? []) as Pick<AppointmentRow, "id" | "quoted_price_cents">[],
    payload.assignments ?? [],
  );

  await ctx.client
    .from("recovery_plans")
    .update({ impact_json: impact, updated_at: new Date().toISOString() })
    .eq("id", planId);

  return { ok: true, data: impact };
}