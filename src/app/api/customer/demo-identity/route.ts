import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody } from "@/lib/http/mutation-request";
import { withMutationRoute } from "@/lib/http/handle-mutation-route";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";
import {
  clearDemoCustomerCookie,
  loadValidatedDemoCustomer,
  resolveDemoCustomerFromCookie,
  setDemoCustomerCookie,
  toDemoCustomerProfile,
} from "@/lib/security/demo-customer-identity";

const bodySchema = z.object({
  customerId: z.string().uuid(),
});

/** Returns the server-validated demo customer bound to the HTTP-only cookie for this session. */
export async function GET() {
  return withReadSessionRoute(async ({ scope, client }) => {
    const customer = await resolveDemoCustomerFromCookie(client, scope.demoSessionId);
    if (!customer) {
      return NextResponse.json({
        customer: null,
        disclaimer: "No demo profile selected — synthetic demo only, not a login.",
      });
    }
    return NextResponse.json({
      customer: toDemoCustomerProfile(customer),
      disclaimer: "Synthetic demo identity from server cookie — not authentication.",
    });
  });
}

export async function POST(request: Request) {
  return withMutationRoute(request, async ({ scope, client }) => {
    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

    const row = await loadValidatedDemoCustomer(client, scope.demoSessionId, parsed.data.customerId);
    if (!row) {
      return apiError(404, "CUSTOMER_NOT_FOUND", "Demo customer not found in this session.");
    }

    try {
      await setDemoCustomerCookie(row.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to set demo identity";
      return apiError(400, "IDENTITY_SET_FAILED", message);
    }

    return NextResponse.json({
      ok: true,
      customer: toDemoCustomerProfile(row),
      disclaimer: "Demo identity selected — not a login session.",
    });
  });
}

export async function DELETE(request: Request) {
  return withMutationRoute(request, async () => {
    await clearDemoCustomerCookie();
    return NextResponse.json({ ok: true });
  });
}