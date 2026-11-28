import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { probeRecoveryRpcCapabilities } from "@/lib/db/recovery-rpc-probe";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import {
  loadMarcusRiveraPreset,
  reportTechnicianDisruption,
  syntheticMarcusDisruptionWindow,
} from "@/lib/workflows/disruptions";
import { runRecoveryAnalysisWorkflow, approveRecoveryPlan } from "@/lib/workflows/recovery-orchestration";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

function requestText(id: (typeof DEMO_EXAMPLE_REQUESTS)[number]["id"]): string {
  const row = DEMO_EXAMPLE_REQUESTS.find((r) => r.id === id);
  if (!row) throw new Error(`Unknown demo request ${id}`);
  return row.text;
}
import { loadWorkflowTimeline } from "@/lib/workflows/persistence";
import { buildMissionControlStatusPayload } from "@/lib/workflows/mission-control-payload";
import { getWorkflowRunById } from "@/lib/workflows/workflow-run-read";

const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

async function createIsolatedDemoSession(label: string): Promise<{ demoSessionId: string; sessionToken: string }> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session insert failed");
  await seedTexasComfortHvac(client, data.id);
  await client
    .from("demo_sessions")
    .update({ initialized_at: new Date().toISOString() })
    .eq("id", data.id);
  return { demoSessionId: data.id, sessionToken };
}

async function deleteDemoSession(demoSessionId: string): Promise<void> {
  await requireServiceSupabase().from("demo_sessions").delete().eq("id", demoSessionId);
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)("Mission Control workflow compatibility (integration)", () => {
  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("loads completed recovery timeline and status payload", async () => {
    const caps = await probeRecoveryRpcCapabilities(requireServiceSupabase());
    if (!caps.hardened) return;

    const scope = await createIsolatedDemoSession("mc-recovery");
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = { client, ...scope };
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(ctx, {
      technicianId: marcus.technicianId,
      reason: "Mission control test",
      unavailableFrom: window.unavailableFrom,
      unavailableUntil: window.unavailableUntil,
    });

    const analysis = await runRecoveryAnalysisWorkflow(client, scope, {
      disruptionId: disruption.id,
      idempotencyKey: `mc-${randomBytes(4).toString("hex")}`,
    });

    await approveRecoveryPlan(client, scope, analysis.runId, {
      idempotencyKey: `mc-apply-${randomBytes(4).toString("hex")}`,
    });

    const row = await getWorkflowRunById(client, analysis.runId, scope.demoSessionId);
    expect(row?.workflow_type).toBe("recovery");
    const payload = buildMissionControlStatusPayload(row!);
    expect(payload.workflowType).toBe("recovery");
    expect(payload.status).toBe("completed");

    const timeline = await loadWorkflowTimeline(client, analysis.runId, scope.demoSessionId);
    expect(timeline.steps.some((s) => s.agent_name === "impact_analysis")).toBe(true);
    expect(timeline.tools.some((t) => t.tool_name === "getAffectedAppointments")).toBe(true);
  }, 240_000);

  it("loads completed booking timeline", async () => {
    const scope = await createIsolatedDemoSession("mc-booking");
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const result = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: requestText("ac_booking"),
      idempotencyKey: `mc-book-${randomBytes(4).toString("hex")}`,
    });
    const row = await getWorkflowRunById(client, result.runId, scope.demoSessionId);
    expect(row?.workflow_type).toBe("booking");
    const timeline = await loadWorkflowTimeline(client, result.runId, scope.demoSessionId);
    expect(timeline.steps.length).toBeGreaterThan(0);
  }, 240_000);

  it("rejects cross-session workflow lookup", async () => {
    const a = await createIsolatedDemoSession("mc-cross-a");
    const b = await createIsolatedDemoSession("mc-cross-b");
    createdSessionIds.push(a.demoSessionId, b.demoSessionId);
    const client = requireServiceSupabase();
    const result = await runBookingPreparationWorkflow(client, a, {
      customerRequest: requestText("ac_booking"),
      idempotencyKey: `mc-x-${randomBytes(4).toString("hex")}`,
    });
    const foreign = await getWorkflowRunById(client, result.runId, b.demoSessionId);
    expect(foreign).toBeNull();
  }, 240_000);
});