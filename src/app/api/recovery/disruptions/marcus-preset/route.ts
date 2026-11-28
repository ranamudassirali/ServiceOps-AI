import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import {
  loadMarcusRiveraPreset,
  reportTechnicianDisruption,
  syntheticMarcusDisruptionWindow,
} from "@/lib/workflows/disruptions";
import { findActiveMarcusDisruption } from "@/lib/workflows/recovery-session-context";

export async function POST(request: Request) {
  return withMutationRoute(request, async ({ scope, client }) => {
    await assertApiRateLimit(client, `marcus_preset:${scope.demoSessionId}`, 3);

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
          return apiError(409, "ACTIVE_DISRUPTION_EXISTS", message);
        }
        return NextResponse.json({
          disruptionId: existing.id,
          technician: marcus,
          reused: true,
          message: "Existing disruption loaded. You can resume recovery analysis.",
        });
      }
      return mapThrownError(err);
    }
  });
}