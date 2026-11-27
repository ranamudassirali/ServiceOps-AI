import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { getWorkflowRun, loadWorkflowTimeline } from "@/lib/workflows/persistence";

type Params = { params: Promise<{ runId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { runId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }

  const client = requireServiceSupabase();
  const run = await getWorkflowRun(client, runId, scope.demoSessionId);
  if (!run) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const timeline = await loadWorkflowTimeline(client, runId, scope.demoSessionId);
  return NextResponse.json({
    runId,
    status: run.status,
    steps: timeline.steps,
    toolExecutions: timeline.tools,
  });
}