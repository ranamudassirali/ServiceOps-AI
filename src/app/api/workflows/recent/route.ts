import { NextResponse } from "next/server";

import { requireServiceSupabase } from "@/lib/db/client";
import { formatChicagoDateTime } from "@/lib/format/datetime";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { listRecentWorkflowRuns } from "@/lib/workflows/workflow-run-list";

export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }

  try {
    const client = requireServiceSupabase();
    const runs = await listRecentWorkflowRuns(client, scope.demoSessionId);
    return NextResponse.json({
      runs: runs.map((r) => ({
        ...r,
        startedChicago: formatChicagoDateTime(r.startedAt),
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list workflows";
    return NextResponse.json({ error: "LOAD_FAILED", message }, { status: 500 });
  }
}