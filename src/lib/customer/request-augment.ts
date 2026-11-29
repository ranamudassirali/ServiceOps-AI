import type { CustomerRow } from "@/types/database";

/** Prefix synthetic account context so intake tools resolve the selected demo customer — not authentication. */
export function augmentCustomerRequestWithDemoProfile(customer: CustomerRow, userMessage: string): string {
  const address = `${customer.address_line1}, ${customer.city}, ${customer.state} ${customer.postal_code}`;
  const header = [
    `Demo account context (synthetic): ${customer.full_name}`,
    `Email: ${customer.email}`,
    `Service address: ${address}`,
    `Phone: ${customer.phone}`,
  ].join("\n");

  return `${header}\n\nCustomer request:\n${userMessage.trim()}`;
}