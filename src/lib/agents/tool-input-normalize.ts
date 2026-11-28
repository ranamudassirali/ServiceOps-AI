import type { ToolName } from "@/lib/tools/registry";

/** Normalize common LLM tool-argument shapes before Zod validation. */
export function normalizeAgentToolInput(name: ToolName, parsed: unknown): unknown {
  if (typeof parsed !== "object" || parsed === null) return parsed;
  const obj = { ...(parsed as Record<string, unknown>) };

  if (name === "validateServiceArea" && obj.address && typeof obj.address === "object") {
    const addr = { ...(obj.address as Record<string, unknown>) };
    if (typeof addr.street === "string" && !addr.line1) addr.line1 = addr.street;
    if (typeof addr.zip === "string" && !addr.postalCode) addr.postalCode = addr.zip;
    if (typeof addr.postal_code === "string" && !addr.postalCode) addr.postalCode = addr.postal_code;
    obj.address = addr;
  }

  if (name === "findCustomer") {
    if (typeof obj.customerEmail === "string" && !obj.email) obj.email = obj.customerEmail;
    if (typeof obj.phoneNumber === "string" && !obj.phone) obj.phone = obj.phoneNumber;
  }

  if (name === "getServiceDetails" || name === "listServiceCatalog") {
    if (typeof obj.code === "string" && !obj.serviceCode) obj.serviceCode = obj.code;
  }

  if (name === "getEligibleTechnicians" || name === "rankEligibleTechnicians" || name === "validateBooking") {
    if (typeof obj.service_id === "string" && !obj.serviceId) obj.serviceId = obj.service_id;
    if (typeof obj.technician_id === "string" && !obj.technicianId) obj.technicianId = obj.technician_id;
    if (typeof obj.customer_id === "string" && !obj.customerId) obj.customerId = obj.customer_id;
    if (typeof obj.slot_start === "string" && !obj.slotStart) obj.slotStart = obj.slot_start;
    if (typeof obj.slot_end === "string" && !obj.slotEnd) obj.slotEnd = obj.slot_end;
    if (typeof obj.quoted_price_cents === "number" && obj.quotedPriceCents === undefined) {
      obj.quotedPriceCents = obj.quoted_price_cents;
    }
  }

  if (name === "calculateServiceQuote") {
    if (typeof obj.service_id === "string" && !obj.serviceId) obj.serviceId = obj.service_id;
  }

  if (name === "getAvailableSlots") {
    if (typeof obj.service_id === "string" && !obj.serviceId) obj.serviceId = obj.service_id;
    if (typeof obj.from_date === "string" && !obj.fromDate) obj.fromDate = obj.from_date;
    if (typeof obj.to_date === "string" && !obj.toDate) obj.toDate = obj.to_date;
  }

  if (name === "validateBooking" && typeof obj.customerConfirmed !== "boolean") {
    if (obj.customer_confirmed === true) obj.customerConfirmed = true;
    if (obj.customer_confirmed === false) obj.customerConfirmed = false;
  }

  return obj;
}