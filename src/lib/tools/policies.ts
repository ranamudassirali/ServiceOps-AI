import {
  calculateServiceQuoteInputSchema,
  getServiceDetailsInputSchema,
} from "@/lib/validation/tools";
import { calculateServiceQuotePure } from "@/lib/tools/logic/pricing";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { BusinessPolicyRow, ServiceRow } from "@/types/database";

export async function getBusinessPolicies(
  ctx: ToolContext,
): Promise<ToolResult<BusinessPolicyRow[]>> {
  const { data, error } = await ctx.client
    .from("business_policies")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("active", true);
  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }
  return { ok: true, data: (data ?? []) as BusinessPolicyRow[] };
}

export async function getServiceDetails(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<ServiceRow>> {
  const parsed = getServiceDetailsInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  let q = ctx.client
    .from("services")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("active", true);
  if (parsed.data.serviceId) q = q.eq("id", parsed.data.serviceId);
  if (parsed.data.serviceCode) q = q.eq("code", parsed.data.serviceCode);
  const { data, error } = await q.maybeSingle();
  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }
  if (!data) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Service not found." }] };
  }
  return { ok: true, data: data as ServiceRow };
}

export async function calculateServiceQuote(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<ReturnType<typeof calculateServiceQuotePure>>> {
  const parsed = calculateServiceQuoteInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  const svc = await getServiceDetails(ctx, { serviceId: parsed.data.serviceId });
  if (!svc.ok) {
    return { ok: false, errors: svc.errors };
  }
  const quote = calculateServiceQuotePure(svc.data, parsed.data.urgency);
  return { ok: true, data: quote };
}