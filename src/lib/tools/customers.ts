import {
  createCustomerInputSchema,
  findCustomerInputSchema,
  validateServiceAreaInputSchema,
} from "@/lib/validation/tools";
import { validateServiceAreaPure } from "@/lib/tools/logic/service-area";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { BusinessRow, CustomerRow } from "@/types/database";

async function loadBusiness(ctx: ToolContext): Promise<BusinessRow | null> {
  const { data } = await ctx.client
    .from("businesses")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  return data as BusinessRow | null;
}

export async function findCustomer(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<CustomerRow | null>> {
  const parsed = findCustomerInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  const input = parsed.data;
  let q = ctx.client
    .from("customers")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId);

  if (input.customerId) q = q.eq("id", input.customerId);
  if (input.email) q = q.eq("email", input.email);
  if (input.phone) q = q.eq("phone", input.phone);

  const { data, error } = await q.maybeSingle();
  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }
  return { ok: true, data: (data as CustomerRow | null) ?? null };
}

export async function createCustomer(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<CustomerRow>> {
  const parsed = createCustomerInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  const { fullName, email, phone, address } = parsed.data;
  const { data, error } = await ctx.client
    .from("customers")
    .insert({
      demo_session_id: ctx.demoSessionId,
      full_name: fullName,
      email,
      phone,
      address_line1: address.line1,
      address_line2: address.line2 ?? null,
      city: address.city,
      state: address.state,
      postal_code: address.postalCode,
      latitude: address.latitude ?? null,
      longitude: address.longitude ?? null,
    })
    .select("*")
    .single();

  if (error) {
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }
  return { ok: true, data: data as CustomerRow };
}

export async function validateServiceArea(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<{ inArea: boolean; reason?: string }>> {
  const parsed = validateServiceAreaInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  const business = await loadBusiness(ctx);
  if (!business) {
    return { ok: false, errors: [{ code: "NO_BUSINESS", message: "Business not found for session." }] };
  }
  const result = validateServiceAreaPure(parsed.data.address, business.service_area_json);
  return { ok: true, data: result };
}