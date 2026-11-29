import { NextResponse } from "next/server";
import { jsonFromBookingWorkflowResult } from "@/lib/http/booking-workflow-response";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import { listRecentBookingRuns, pickRestorableOperationsWorkflow } from "@/lib/workflows/booking-workflow-query";
import { getWorkflowRun } from "@/lib/workflows/persistence";

/** Restores the latest in-flight or completed operations-channel booking workflow for the demo session. */
export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }

  try {
    const client = requireServiceSupabase();
    const rows = await listRecentBookingRuns(client, scope.demoSessionId);
    const picked = pickRestorableOperationsWorkflow(rows);
    if (!picked) {
      return NextResponse.json({ workflow: null });
    }

    const row = await getWorkflowRun(client, picked.id, scope.demoSessionId);
    if (!row) {
      return NextResponse.json({ workflow: null });
    }

    const state = row.state_json as BookingWorkflowState;
    return NextResponse.json({
      workflow: {
        ...jsonFromBookingWorkflowResult(
          { runId: row.id, status: state.status, state },
          true,
        ),
        runId: row.id,
        workflowStatus: row.status,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load workflow";
    return NextResponse.json({ error: "LOAD_FAILED", message }, { status: 500 });
  }
}