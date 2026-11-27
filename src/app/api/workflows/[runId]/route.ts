import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { getWorkflowRun } from "@/lib/workflows/persistence";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import { summarizeUsage } from "@/lib/llm/budget";

type Params = { params: Promise<{ runId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { runId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }

  const client = requireServiceSupabase();
  const row = await getWorkflowRun(client, runId, scope.demoSessionId);
  if (!row) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const state = row.state_json as BookingWorkflowState;
  return NextResponse.json({
    runId,
    status: row.status,
    startedAt: row.started_at,
    stage: state.stage,
    executionMode: state.executionMode,
    customerFacingResponse: state.customerFacingResponse,
    clarificationQuestion: state.clarificationQuestion,
    proposal: state.proposal,
    supervisor: state.supervisor,
    usage: summarizeUsage(state.budget),
    simulated: state.executionMode === "mock",
  });
}