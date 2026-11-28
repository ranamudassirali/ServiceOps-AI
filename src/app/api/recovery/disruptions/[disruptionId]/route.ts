import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { getRecoveryDisruptionContext } from "@/lib/workflows/recovery-session-context";

type Params = { params: Promise<{ disruptionId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { disruptionId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }
  const client = requireServiceSupabase();
  try {
    const context = await getRecoveryDisruptionContext(client, scope.demoSessionId, disruptionId);
    if (!context) {
      return NextResponse.json({ error: "NOT_FOUND", message: "Active disruption not found in session." }, { status: 404 });
    }
    return NextResponse.json(context);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load disruption context";
    return NextResponse.json({ error: "LOAD_FAILED", message }, { status: 500 });
  }
}