import { NextResponse } from "next/server";
import { listSessionDemoCustomers } from "@/lib/security/demo-customer-identity";
import { withReadSessionRoute } from "@/lib/http/with-read-session-route";

export async function GET() {
  return withReadSessionRoute(async ({ scope, client }) => {
    const customers = await listSessionDemoCustomers(client, scope.demoSessionId);
    return NextResponse.json({
      customers,
      disclaimer:
        "Synthetic demo identities only — selecting a profile does not authenticate you or grant access to real accounts.",
    });
  });
}