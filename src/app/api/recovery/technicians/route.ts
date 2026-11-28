import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { listEligibleTechniciansForDisruption } from "@/lib/workflows/disruptions";

export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }
  const client = requireServiceSupabase();
  const technicians = await listEligibleTechniciansForDisruption({
    client,
    demoSessionId: scope.demoSessionId,
    sessionToken: scope.sessionToken,
  });
  return NextResponse.json({
    technicians: technicians.map((t) => ({
      id: t.id,
      employeeCode: t.employee_code,
      name: t.full_name,
      status: t.status,
    })),
  });
}