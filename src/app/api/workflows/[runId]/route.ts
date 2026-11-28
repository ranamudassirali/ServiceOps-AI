import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { buildMissionControlStatusPayload } from "@/lib/workflows/mission-control-payload";
import { getWorkflowRunById } from "@/lib/workflows/workflow-run-read";

type Params = { params: Promise<{ runId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { runId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }

  try {
    const client = requireServiceSupabase();
    const row = await getWorkflowRunById(client, runId, scope.demoSessionId);
    if (!row) {
      return NextResponse.json({ error: "NOT_FOUND", message: "Workflow run not found in session." }, { status: 404 });
    }

    return NextResponse.json(buildMissionControlStatusPayload(row));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load workflow";
    return NextResponse.json({ error: "LOAD_FAILED", message }, { status: 500 });
  }
}