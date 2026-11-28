import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import {
  loadMarcusRiveraPreset,
  reportTechnicianDisruption,
  syntheticMarcusDisruptionWindow,
} from "@/lib/workflows/disruptions";
import {
  findActiveMarcusDisruption,
  getRecoveryDisruptionContext,
  listActiveDisruptionsForSession,
} from "@/lib/workflows/recovery-session-context";
import { pickActiveDisruptionId } from "@/features/recovery/recovery-center-storage";
import { runRecoveryAnalysisWorkflow } from "@/lib/workflows/recovery-orchestration";
import { supersedeStaleRecoveryWorkflows } from "@/lib/workflows/recovery-persistence";

const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

async function createIsolatedDemoSession(): Promise<{ demoSessionId: string; sessionToken: string }> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "recovery-rehydration-test" })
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

describe.skipIf(!configured || !mockLlm)("Recovery Center session rehydration (integration)", () => {
  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("lists active disruptions scoped to session", async () => {
    const a = await createIsolatedDemoSession();
    const b = await createIsolatedDemoSession();
    createdSessionIds.push(a.demoSessionId, b.demoSessionId);
    const client = requireServiceSupabase();
    const marcus = await loadMarcusRiveraPreset(client, a.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(
      { client, demoSessionId: a.demoSessionId, sessionToken: a.sessionToken },
      {
        technicianId: marcus.technicianId,
        reason: "Rehydration test",
        unavailableFrom: window.unavailableFrom,
        unavailableUntil: window.unavailableUntil,
      },
    );

    const listA = await listActiveDisruptionsForSession(client, a.demoSessionId);
    const listB = await listActiveDisruptionsForSession(client, b.demoSessionId);
    expect(listA.some((d) => d.id === disruption.id)).toBe(true);
    expect(listB.some((d) => d.id === disruption.id)).toBe(false);
    expect(pickActiveDisruptionId(disruption.id, listA)).toBe(disruption.id);
  });

  it("returns latest workflow context without mutating appointments", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = { client, ...scope };
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(ctx, {
      technicianId: marcus.technicianId,
      reason: "Context load test",
      unavailableFrom: window.unavailableFrom,
      unavailableUntil: window.unavailableUntil,
    });

    const before = await client.from("appointments").select("id, technician_id").eq("demo_session_id", scope.demoSessionId);

    const analysis = await runRecoveryAnalysisWorkflow(client, scope, {
      disruptionId: disruption.id,
      idempotencyKey: `rehyd-${randomBytes(4).toString("hex")}`,
    });

    const context = await getRecoveryDisruptionContext(client, scope.demoSessionId, disruption.id);
    expect(context?.latestWorkflow?.runId).toBe(analysis.runId);
    expect(context?.latestWorkflow?.status).toBe(analysis.status);
    expect(context?.latestWorkflow?.state.impact?.affectedCount).toBeGreaterThan(0);

    const after = await client.from("appointments").select("id, technician_id").eq("demo_session_id", scope.demoSessionId);
    expect(after.data).toEqual(before.data);
  }, 180_000);

  it("finds existing Marcus disruption for preset reuse", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = { client, ...scope };
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const created = await reportTechnicianDisruption(ctx, {
      technicianId: marcus.technicianId,
      reason: "Marcus reuse test",
      unavailableFrom: window.unavailableFrom,
    });

    const found = await findActiveMarcusDisruption(client, scope.demoSessionId);
    expect(found?.id).toBe(created.id);
  });

  it("allows failed analysis retry via supersede without duplicate disruption", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = { client, ...scope };
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(ctx, {
      technicianId: marcus.technicianId,
      reason: "Retry test",
      unavailableFrom: window.unavailableFrom,
    });

    const runId = await client
      .from("workflow_runs")
      .insert({
        demo_session_id: scope.demoSessionId,
        workflow_type: "recovery",
        status: "running",
        state_json: {
          runId: "pending",
          demoSessionId: scope.demoSessionId,
          disruptionId: disruption.id,
          executionMode: "mock",
          status: "running",
          stage: "impact",
          replanAttempts: 0,
        },
      })
      .select("id")
      .single();

    const superseded = await supersedeStaleRecoveryWorkflows(client, scope.demoSessionId, disruption.id);
    expect(superseded).toBe(1);

    const analysis = await runRecoveryAnalysisWorkflow(client, scope, {
      disruptionId: disruption.id,
      idempotencyKey: `retry-${randomBytes(4).toString("hex")}`,
    });
    expect(analysis.runId).not.toBe(runId.data?.id);

    const { count: disruptionCount } = await client
      .from("disruptions")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId)
      .eq("technician_id", marcus.technicianId)
      .eq("status", "active");
    expect(disruptionCount).toBe(1);
  }, 180_000);

  it("blocks cross-session disruption context access", async () => {
    const a = await createIsolatedDemoSession();
    const b = await createIsolatedDemoSession();
    createdSessionIds.push(a.demoSessionId, b.demoSessionId);
    const client = requireServiceSupabase();
    const marcus = await loadMarcusRiveraPreset(client, a.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(
      { client, demoSessionId: a.demoSessionId, sessionToken: a.sessionToken },
      {
        technicianId: marcus.technicianId,
        reason: "Cross session",
        unavailableFrom: window.unavailableFrom,
      },
    );

    const foreign = await getRecoveryDisruptionContext(client, b.demoSessionId, disruption.id);
    expect(foreign).toBeNull();
  });
});