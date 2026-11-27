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

  return obj;
}