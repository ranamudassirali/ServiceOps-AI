import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import {
  loadMarcusRiveraPreset,
  reportTechnicianDisruption,
  syntheticMarcusDisruptionWindow,
} from "@/lib/workflows/disruptions";
import { findActiveMarcusDisruption } from "@/lib/workflows/recovery-session-context";

export async function POST() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }
  const client = requireServiceSupabase();
  try {
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(
      { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken },
      {
        technicianId: marcus.technicianId,
        reason: "Sudden illness — unavailable for scheduled route (judge demo preset)",
        unavailableFrom: window.unavailableFrom,
        unavailableUntil: window.unavailableUntil,
        notes: "Synthetic Marcus Rivera disruption for Workflow B demo",
      },
    );
    return NextResponse.json({
      disruptionId: disruption.id,
      technician: marcus,
      window,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed";
    if (message === "ACTIVE_DISRUPTION_EXISTS") {
      const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
      const existing = await findActiveMarcusDisruption(client, scope.demoSessionId);
      if (!existing) {
        return NextResponse.json({ error: "ACTIVE_DISRUPTION_EXISTS", message }, { status: 409 });
      }
      return NextResponse.json({
        disruptionId: existing.id,
        technician: marcus,
        reused: true,
        message: "Existing disruption loaded. You can resume recovery analysis.",
      });
    }
    return NextResponse.json({ error: "PRESET_FAILED", message }, { status: 500 });
  }
}