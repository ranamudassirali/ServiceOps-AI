import type { ToolExecutionAudit } from "@/lib/agents/tool-bridge";

const MAX_SLOT_SAMPLES = 6;

/** Keep audit rows JSON-safe and bounded for PostgREST / Mission Control. */
export function sanitizeToolAuditForStorage(audit: ToolExecutionAudit): ToolExecutionAudit {
  if (audit.toolName === "getAvailableSlots" && audit.success && audit.resultJson && typeof audit.resultJson === "object") {
    const data = audit.resultJson as { slots?: Array<{ start: string; end: string; technicianIds?: string[] }> };
    if (Array.isArray(data.slots)) {
      return {
        ...audit,
        resultJson: {
          slots: data.slots.slice(0, MAX_SLOT_SAMPLES).map((slot) => ({
            start: slot.start,
            end: slot.end,
            technicianCount: slot.technicianIds?.length ?? 0,
          })),
          totalSlotsFound: data.slots.length,
          truncated: data.slots.length > MAX_SLOT_SAMPLES,
        },
      };
    }
  }

  if (audit.toolName === "getEligibleTechnicians" && audit.success && Array.isArray(audit.resultJson)) {
    return {
      ...audit,
      resultJson: (audit.resultJson as Array<{ id: string; full_name: string; employee_code?: string }>).map((t) => ({
        id: t.id,
        fullName: t.full_name,
        employeeCode: t.employee_code,
      })),
    };
  }

  return audit;
}