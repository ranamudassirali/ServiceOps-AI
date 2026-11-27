import type { ToolName } from "@/lib/tools/registry";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { IntakeOutput, TriageOutput } from "@/lib/agents/schemas";
import type { ServiceProposal } from "@/lib/workflows/booking-state";
import type { CustomerRow, ServiceRow, TechnicianRow } from "@/types/database";
import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import { runOrchestratorTool } from "@/lib/agents/tool-bridge";
import {
  pickSlotForPreference,
  relativeNextWeekDayOffsets,
  resolvePreferredWindow,
  validateProposalAgainstPreferences,
} from "@/lib/workflows/scheduling-preference";

export type ProposalAssemblyResult =
  | { ok: true; proposal: ServiceProposal }
  | { ok: false; code: "NO_CUSTOMER" | "NO_SERVICE" | "NO_SLOTS" | "NO_TECH" | "QUOTE_FAILED" | "SCHEDULE_PREFERENCE"; message: string };

export type AssembleProposalOutput = {
  result: ProposalAssemblyResult;
  audits: ToolExecutionAudit[];
};

const ORCHESTRATOR_PHASE = "proposal_assembly";

export async function assembleServiceProposal(
  ctx: ToolContext,
  intake: IntakeOutput,
  triage: TriageOutput,
  customerFromTools: CustomerRow | null,
  referenceDate: Date,
): Promise<AssembleProposalOutput> {
  const audits: ToolExecutionAudit[] = [];

  const customer = await resolveCustomer(ctx, intake, customerFromTools, audits);
  if (!customer) {
    return {
      result: { ok: false, code: "NO_CUSTOMER", message: "Customer could not be resolved from intake." },
      audits,
    };
  }

  const serviceRes = await orchestrateTool(
    audits,
    "getServiceDetails",
    ctx,
    { serviceCode: triage.serviceCode, serviceId: triage.serviceId },
  );
  if (!serviceRes.ok || !serviceRes.data) {
    return {
      result: { ok: false, code: "NO_SERVICE", message: "Service catalogue entry not found." },
      audits,
    };
  }
  const service = serviceRes.data as ServiceRow;

  const address = intake.address ?? {
    line1: customer.address_line1,
    city: customer.city,
    state: customer.state,
    postalCode: customer.postal_code,
  };

  const quoteRes = await orchestrateTool(audits, "calculateServiceQuote", ctx, {
    serviceId: service.id,
    urgency: triage.urgency === "emergency" ? "emergency" : triage.urgency === "high" ? "high" : "normal",
    address,
  });
  if (!quoteRes.ok) {
    return {
      result: {
        ok: false,
        code: "QUOTE_FAILED",
        message: quoteRes.errors[0]?.message ?? "Quote failed.",
      },
      audits,
    };
  }

  const quotedPriceCents = (quoteRes.data as { totalCents: number }).totalCents;

  const pref = intake.preferredWindow?.dateIso;
  const dayOffsets =
    pref && !pref.startsWith("relative:") ? [0] : relativeNextWeekDayOffsets();

  let pick: { start: string; end: string } | null = null;
  for (const offset of dayOffsets) {
    const window =
      pref && !pref.startsWith("relative:")
        ? resolvePreferredWindow(intake, referenceDate, 0)
        : resolvePreferredWindow(intake, referenceDate, offset);

    const slotsRes = await orchestrateTool(audits, "getAvailableSlots", ctx, {
      serviceId: service.id,
      fromDate: window.from.toISOString(),
      toDate: window.to.toISOString(),
      address,
    });
    const slotPayload = slotsRes.ok
      ? (slotsRes.data as { slots: { start: string; end: string; technicianIds: string[] }[] })
      : null;
    if (!slotPayload?.slots.length) {
      continue;
    }

    const candidate = pickSlotForPreference(slotPayload.slots, intake, referenceDate.toISOString());
    if (candidate) {
      pick = candidate;
      break;
    }
  }

  if (!pick) {
    return {
      result: {
        ok: false,
        code: "SCHEDULE_PREFERENCE",
        message: "No slots match the customer’s preferred next-week morning window.",
      },
      audits,
    };
  }

  const preferenceCheck = validateProposalAgainstPreferences(intake, pick.start, referenceDate.toISOString());
  if (!preferenceCheck.ok) {
    return { result: { ok: false, code: "SCHEDULE_PREFERENCE", message: preferenceCheck.message }, audits };
  }

  const eligibleRes = await orchestrateTool(audits, "getEligibleTechnicians", ctx, {
    serviceId: service.id,
    slotStart: pick.start,
    slotEnd: pick.end,
  });
  if (!eligibleRes.ok || !(eligibleRes.data as TechnicianRow[])?.length) {
    return {
      result: { ok: false, code: "NO_TECH", message: "No qualified technician available for selected slot." },
      audits,
    };
  }

  const eligible = eligibleRes.data as TechnicianRow[];
  const rankedRes = await orchestrateTool(audits, "rankEligibleTechnicians", ctx, {
    serviceId: service.id,
    slotStart: pick.start,
    slotEnd: pick.end,
    technicianIds: eligible.map((t) => t.id),
  });

  const pickId = rankedRes.ok
    ? (rankedRes.data as { orderedTechnicianIds: string[] }).orderedTechnicianIds[0]
    : eligible[0]?.id;
  const technician = eligible.find((t) => t.id === pickId) ?? eligible[0];
  if (!technician) {
    return { result: { ok: false, code: "NO_TECH", message: "No qualified technician available." }, audits };
  }

  const validateRes = await orchestrateTool(audits, "validateBooking", ctx, {
    customerId: customer.id,
    serviceId: service.id,
    technicianId: technician.id,
    slotStart: pick.start,
    slotEnd: pick.end,
    quotedPriceCents,
    address,
    customerConfirmed: false,
  });
  if (!validateRes.ok) {
    return {
      result: {
        ok: false,
        code: "NO_TECH",
        message: validateRes.errors[0]?.message ?? "Booking validation failed.",
      },
      audits,
    };
  }

  const validation = validateRes.data as { valid: boolean; errors: { code: string; message: string }[] };
  const blocking = validation.errors.filter((e) => e.code !== "CONFIRMATION_REQUIRED");
  if (!validation.valid && blocking.length > 0) {
    return {
      result: {
        ok: false,
        code: "NO_TECH",
        message: blocking[0]?.message ?? "Booking validation failed.",
      },
      audits,
    };
  }

  return {
    result: {
      ok: true,
      proposal: {
        customerId: customer.id,
        customerName: customer.full_name,
        serviceId: service.id,
        serviceCode: service.code,
        serviceName: service.name,
        quotedPriceCents,
        technicianId: technician.id,
        technicianName: technician.full_name,
        slotStart: pick.start,
        slotEnd: pick.end,
        address,
        booked: false,
        awaitingCustomerConfirmation: true,
      },
    },
    audits,
  };
}

export async function runSupervisorValidationTools(
  ctx: ToolContext,
  proposal: ServiceProposal,
): Promise<{ audits: ToolExecutionAudit[]; validation: ToolResult<{ valid: boolean; errors: { code: string; message: string }[] }> }> {
  const audits: ToolExecutionAudit[] = [];
  const validation = await orchestrateTool(audits, "validateBooking", ctx, {
    customerId: proposal.customerId,
    serviceId: proposal.serviceId,
    technicianId: proposal.technicianId!,
    slotStart: proposal.slotStart!,
    slotEnd: proposal.slotEnd!,
    quotedPriceCents: proposal.quotedPriceCents,
    address: proposal.address,
    customerConfirmed: false,
  }, "supervision");

  return {
    audits,
    validation: validation as ToolResult<{ valid: boolean; errors: { code: string; message: string }[] }>,
  };
}

async function resolveCustomer(
  ctx: ToolContext,
  intake: IntakeOutput,
  customerFromTools: CustomerRow | null,
  audits: ToolExecutionAudit[],
): Promise<CustomerRow | null> {
  if (customerFromTools) {
    return customerFromTools;
  }
  if (intake.customerId) {
    const res = await orchestrateTool(audits, "findCustomer", ctx, { customerId: intake.customerId });
    return res.ok ? (res.data as CustomerRow | null) : null;
  }
  if (intake.customerRef) {
    const email = intake.customerRef.includes("@") ? intake.customerRef : undefined;
    const res = await orchestrateTool(
      audits,
      "findCustomer",
      ctx,
      email ? { email } : { phone: intake.customerRef },
    );
    return res.ok ? (res.data as CustomerRow | null) : null;
  }
  return null;
}

async function orchestrateTool<T extends ToolName>(
  audits: ToolExecutionAudit[],
  name: T,
  ctx: ToolContext,
  input: unknown,
  phase = ORCHESTRATOR_PHASE,
): Promise<ToolResult<unknown>> {
  const { toolResult, audit } = await runOrchestratorTool(name, input, ctx, phase);
  audits.push(audit);
  return toolResult;
}

export function customerFromToolAudits(audits: { toolName: string; resultJson: unknown; success: boolean }[]): CustomerRow | null {
  for (const audit of audits) {
    if (audit.toolName === "findCustomer" && audit.success) {
      const payload = audit.resultJson;
      if (payload && typeof payload === "object" && ("full_name" in payload || "fullName" in payload)) {
        const row = payload as CustomerRow & { fullName?: string };
        return { ...row, full_name: row.full_name ?? row.fullName ?? "" } as CustomerRow;
      }
    }
  }
  return null;
}