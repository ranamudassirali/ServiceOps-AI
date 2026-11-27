import type { ToolName } from "@/lib/tools/registry";
import type { BookingAgentRole } from "@/lib/agents/schemas";

/** Phase 3 booking preparation — read-only business tools + safe validation writes excluded. */
export const bookingAgentAllowlists: Record<BookingAgentRole, ToolName[]> = {
  /** Planner routes agents only — tools inflate prompts and invite verbose tool loops live. */
  planner: [],
  intake: ["findCustomer", "validateServiceArea"],
  triage: ["getBusinessPolicies", "getServiceDetails", "listServiceCatalog"],
  supervisor: [
    "getServiceDetails",
    "calculateServiceQuote",
    "validateBooking",
    "getEligibleTechnicians",
    "getAvailableSlots",
    "validateServiceArea",
  ],
};

export function isToolAllowedForBookingAgent(role: BookingAgentRole, tool: ToolName): boolean {
  return bookingAgentAllowlists[role].includes(tool);
}