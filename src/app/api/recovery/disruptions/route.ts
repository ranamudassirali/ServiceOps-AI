import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { reportDisruptionInputSchema, reportTechnicianDisruption } from "@/lib/workflows/disruptions";
import { listActiveDisruptionsForSession } from "@/lib/workflows/recovery-session-context";

export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }
  const client = requireServiceSupabase();
  try {
    const disruptions = await listActiveDisruptionsForSession(client, scope.demoSessionId);
    return NextResponse.json({ disruptions });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load disruptions";
    return NextResponse.json({ error: "LOAD_FAILED", message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const parsed = reportDisruptionInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }
  const client = requireServiceSupabase();
  try {
    const disruption = await reportTechnicianDisruption(
      { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken },
      parsed.data,
    );
    return NextResponse.json({ disruptionId: disruption.id, disruption });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed";
    if (message === "ACTIVE_DISRUPTION_EXISTS") {
      return NextResponse.json({ error: "ACTIVE_DISRUPTION_EXISTS", message }, { status: 409 });
    }
    return NextResponse.json({ error: "DISRUPTION_FAILED", message }, { status: 500 });
  }
}