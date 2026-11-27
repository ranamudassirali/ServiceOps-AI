import {
  createBookingInputSchema,
  getAvailableSlotsInputSchema,
  getEligibleTechniciansInputSchema,
  rankEligibleTechniciansInputSchema,
  validateBookingInputSchema,
} from "@/lib/validation/tools";
import {
  hasSchedulingConflict,
  rankTechniciansByScore,
  slotWithinShift,
  technicianHasSkills,
} from "@/lib/tools/logic/scheduling";
import { quotesMatchApproved, calculateServiceQuotePure } from "@/lib/tools/logic/pricing";
import { validateServiceAreaPure } from "@/lib/tools/logic/service-area";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type {
  AppointmentRow,
  BusinessRow,
  ServiceRow,
  TechnicianRow,
  TechnicianShiftRow,
  TechnicianSkillRow,
} from "@/types/database";

const SLOT_STEP_MINUTES = 30;

async function loadBusiness(ctx: ToolContext): Promise<BusinessRow | null> {
  const { data } = await ctx.client
    .from("businesses")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  return data as BusinessRow | null;
}

export async function getEligibleTechnicians(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<TechnicianRow[]>> {
  const parsed = getEligibleTechniciansInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const svcRes = await ctx.client
    .from("services")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("id", parsed.data.serviceId)
    .maybeSingle();
  const service = svcRes.data as ServiceRow | null;
  if (!service) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Service not found." }] };
  }

  const { data: techs } = await ctx.client
    .from("technicians")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("status", "active");
  if (!techs?.length) return { ok: true, data: [] };

  const slotStart = new Date(parsed.data.slotStart);
  const slotEnd = new Date(parsed.data.slotEnd);

  const eligible: TechnicianRow[] = [];
  for (const tech of techs as TechnicianRow[]) {
    const { data: skills } = await ctx.client
      .from("technician_skills")
      .select("*")
      .eq("technician_id", tech.id);
    if (!technicianHasSkills((skills ?? []) as TechnicianSkillRow[], service.required_skills)) {
      continue;
    }

    const { data: shifts } = await ctx.client
      .from("technician_shifts")
      .select("*")
      .eq("technician_id", tech.id);
    if (!slotWithinShift(slotStart, slotEnd, (shifts ?? []) as TechnicianShiftRow[])) {
      continue;
    }

    const { data: appts } = await ctx.client
      .from("appointments")
      .select("scheduled_start, scheduled_end, status")
      .eq("technician_id", tech.id)
      .eq("demo_session_id", ctx.demoSessionId);

    if (hasSchedulingConflict(slotStart, slotEnd, (appts ?? []) as AppointmentRow[])) {
      continue;
    }

    eligible.push(tech);
  }

  return { ok: true, data: eligible };
}

export async function rankEligibleTechnicians(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<{ orderedTechnicianIds: string[] }>> {
  const parsed = rankEligibleTechniciansInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const scores: Record<string, number> = {};
  for (const id of parsed.data.technicianIds) {
    const { count } = await ctx.client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("technician_id", id)
      .eq("demo_session_id", ctx.demoSessionId)
      .in("status", ["scheduled", "confirmed", "in_progress"]);
    scores[id] = 100 - (count ?? 0) * 5;
  }

  return {
    ok: true,
    data: { orderedTechnicianIds: rankTechniciansByScore(parsed.data.technicianIds, scores) },
  };
}

export async function getAvailableSlots(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<{ slots: { start: string; end: string; technicianIds: string[] }[] }>> {
  const parsed = getAvailableSlotsInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const business = await loadBusiness(ctx);
  if (!business) {
    return { ok: false, errors: [{ code: "NO_BUSINESS", message: "Business not found." }] };
  }
  const area = validateServiceAreaPure(parsed.data.address, business.service_area_json);
  if (!area.inArea) {
    return { ok: false, errors: [{ code: "OUT_OF_AREA", message: area.reason ?? "Out of service area." }] };
  }

  const { data: service } = await ctx.client
    .from("services")
    .select("*")
    .eq("id", parsed.data.serviceId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (!service) {
    return { ok: false, errors: [{ code: "NOT_FOUND", message: "Service not found." }] };
  }

  const from = new Date(parsed.data.fromDate);
  const to = new Date(parsed.data.toDate);
  const durationMs = (service as ServiceRow).duration_minutes * 60_000;
  const slots: { start: string; end: string; technicianIds: string[] }[] = [];

  for (let t = from.getTime(); t + durationMs <= to.getTime(); t += SLOT_STEP_MINUTES * 60_000) {
    const start = new Date(t);
    const end = new Date(t + durationMs);
    const elig = await getEligibleTechnicians(ctx, {
      serviceId: parsed.data.serviceId,
      slotStart: start.toISOString(),
      slotEnd: end.toISOString(),
    });
    if (elig.ok && elig.data.length > 0) {
      slots.push({
        start: start.toISOString(),
        end: end.toISOString(),
        technicianIds: elig.data.map((x) => x.id),
      });
    }
  }

  return { ok: true, data: { slots: slots.slice(0, 48) } };
}

export async function validateBooking(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<{ valid: boolean; errors: { code: string; message: string }[] }>> {
  const parsed = validateBookingInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }
  const input = parsed.data;
  const errors: { code: string; message: string }[] = [];

  if (!input.customerConfirmed) {
    errors.push({ code: "CONFIRMATION_REQUIRED", message: "Customer confirmation is required." });
  }

  const business = await loadBusiness(ctx);
  if (!business) {
    errors.push({ code: "NO_BUSINESS", message: "Business not configured." });
  } else {
    const area = validateServiceAreaPure(input.address, business.service_area_json);
    if (!area.inArea) {
      errors.push({ code: "OUT_OF_AREA", message: area.reason ?? "Address out of service area." });
    }
  }

  const { data: customer } = await ctx.client
    .from("customers")
    .select("id")
    .eq("id", input.customerId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (!customer) errors.push({ code: "CUSTOMER_SCOPE", message: "Customer not in session." });

  const { data: service } = await ctx.client
    .from("services")
    .select("*")
    .eq("id", input.serviceId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (!service) {
    errors.push({ code: "SERVICE_SCOPE", message: "Service not in session." });
  } else if ((service as ServiceRow).requires_estimate) {
    errors.push({ code: "ESTIMATE_REQUIRED", message: "This service requires an inspection estimate." });
  } else {
    const quote = calculateServiceQuotePure(service as ServiceRow, "normal");
    if (!quotesMatchApproved(input.quotedPriceCents, quote.totalCents)) {
      errors.push({
        code: "PRICE_MISMATCH",
        message: `Quoted price must be ${quote.totalCents} cents per approved catalogue.`,
      });
    }
  }

  const { data: tech } = await ctx.client
    .from("technicians")
    .select("*")
    .eq("id", input.technicianId)
    .eq("demo_session_id", ctx.demoSessionId)
    .maybeSingle();
  if (!tech || (tech as TechnicianRow).status !== "active") {
    errors.push({ code: "TECH_INACTIVE", message: "Technician not active in session." });
  }

  const slotStart = new Date(input.slotStart);
  const slotEnd = new Date(input.slotEnd);
  if (service && tech) {
    const { data: skills } = await ctx.client
      .from("technician_skills")
      .select("*")
      .eq("technician_id", input.technicianId);
    if (!technicianHasSkills((skills ?? []) as TechnicianSkillRow[], (service as ServiceRow).required_skills)) {
      errors.push({ code: "SKILL_MISMATCH", message: "Technician lacks required skills." });
    }
    const { data: shifts } = await ctx.client
      .from("technician_shifts")
      .select("*")
      .eq("technician_id", input.technicianId);
    if (!slotWithinShift(slotStart, slotEnd, (shifts ?? []) as TechnicianShiftRow[])) {
      errors.push({ code: "OUTSIDE_SHIFT", message: "Slot outside technician shift." });
    }
    const { data: appts } = await ctx.client
      .from("appointments")
      .select("scheduled_start, scheduled_end, status")
      .eq("technician_id", input.technicianId)
      .eq("demo_session_id", ctx.demoSessionId);
    if (hasSchedulingConflict(slotStart, slotEnd, (appts ?? []) as AppointmentRow[])) {
      errors.push({ code: "SCHEDULE_CONFLICT", message: "Overlapping appointment exists." });
    }
  }

  return { ok: true, data: { valid: errors.length === 0, errors } };
}

export async function createBooking(
  ctx: ToolContext,
  raw: unknown,
): Promise<ToolResult<AppointmentRow>> {
  const parsed = createBookingInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: [{ code: "INVALID_INPUT", message: parsed.error.message }] };
  }

  const { idempotencyKey, ...bookingInput } = parsed.data;

  const { data: existing } = await ctx.client
    .from("appointments")
    .select("*")
    .eq("demo_session_id", ctx.demoSessionId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    return { ok: true, data: existing as AppointmentRow };
  }

  const validation = await validateBooking(ctx, bookingInput);
  if (!validation.ok) return validation;
  if (!validation.data.valid) {
    return { ok: false, errors: validation.data.errors };
  }

  const { data, error } = await ctx.client
    .from("appointments")
    .insert({
      demo_session_id: ctx.demoSessionId,
      customer_id: bookingInput.customerId,
      technician_id: bookingInput.technicianId,
      service_id: bookingInput.serviceId,
      service_request_id: bookingInput.serviceRequestId ?? null,
      status: "confirmed",
      scheduled_start: bookingInput.slotStart,
      scheduled_end: bookingInput.slotEnd,
      quoted_price_cents: bookingInput.quotedPriceCents,
      address_json: bookingInput.address,
      idempotency_key: idempotencyKey,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23P01" || error.message.includes("appointments_no_overlap")) {
      return { ok: false, errors: [{ code: "SCHEDULE_CONFLICT", message: "Database rejected overlapping appointment." }] };
    }
    return { ok: false, errors: [{ code: "DB_ERROR", message: error.message }] };
  }

  return { ok: true, data: data as AppointmentRow };
}