import type { DatabaseClient } from "@/lib/db/client";
import type { CustomerRow } from "@/types/database";
import { resolveDemoCustomerFromCookie } from "@/lib/security/demo-customer-identity";

export async function requirePortalCustomerFromCookie(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<CustomerRow> {
  const customer = await resolveDemoCustomerFromCookie(client, demoSessionId);
  if (!customer) {
    throw new PortalCustomerRequiredError();
  }
  return customer;
}

export class PortalCustomerRequiredError extends Error {
  readonly code = "NO_DEMO_IDENTITY" as const;

  constructor(message = "Select a demo customer profile in the customer portal first.") {
    super(message);
    this.name = "PortalCustomerRequiredError";
  }
}