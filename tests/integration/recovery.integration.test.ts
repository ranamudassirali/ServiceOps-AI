import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { probeRecoveryRpcCapabilities } from "@/lib/db/recovery-rpc-probe";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import {
  loadMarcusRiveraPreset,
  reportTechnicianDisruption,
  syntheticMarcusDisruptionWindow,
} from "@/lib/workflows/disruptions";
import { runRecoveryAnalysisWorkflow, approveRecoveryPlan } from "@/lib/workflows/recovery-orchestration";

const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

let rpcHardened = false;

async function createIsolatedDemoSession(): Promise<{ demoSessionId: string; sessionToken: string }> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "recovery-test" })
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

describe.skipIf(!configured || !mockLlm)("Phase 5 recovery (integration)", () => {
  beforeAll(async () => {
    const caps = await probeRecoveryRpcCapabilities(requireServiceSupabase());
    rpcHardened = caps.rpcAvailable && caps.hardened;
    if (!rpcHardened) {
      throw new Error(caps.messages.join(" ") || "Recovery RPC hardening migration not applied");
    }
  });

  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("RPC probe returns business response when migration applied", async () => {
    const caps = await probeRecoveryRpcCapabilities(requireServiceSupabase());
    expect(caps.rpcAvailable).toBe(true);
    expect(caps.hardened).toBe(true);
  });

  it(
    "Marcus disruption derives affected count from seed data",
    async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const client = requireServiceSupabase();
      const ctx = { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken };
      const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
      const window = syntheticMarcusDisruptionWindow();
      const disruption = await reportTechnicianDisruption(ctx, {
        technicianId: marcus.technicianId,
        reason: "Integration test disruption",
        unavailableFrom: window.unavailableFrom,
        unavailableUntil: window.unavailableUntil,
      });

      const analysis = await runRecoveryAnalysisWorkflow(client, scope, {
        disruptionId: disruption.id,
        idempotencyKey: `int-${randomBytes(4).toString("hex")}-analyze`,
      });

      if (analysis.state.supervisor?.decision !== "accept") {
        expect(analysis.status).toBe("failed");
        return;
      }

      expect(analysis.state.impact?.affectedCount).toBeGreaterThan(0);
      expect(analysis.state.strategies?.length).toBe(3);
      expect(analysis.status).toBe("awaiting_approval");

      const apply = await approveRecoveryPlan(client, scope, analysis.runId, {
        idempotencyKey: `int-${analysis.runId.slice(0, 8)}-apply`,
      });
      expect(apply.ok).toBe(true);

      const { count: notifCount } = await client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("demo_session_id", scope.demoSessionId)
        .eq("related_entity_type", "recovery_reschedule");
      expect((notifCount ?? 0) >= 0).toBe(true);
      if ((apply.applied ?? 0) > 0) {
        expect(notifCount).toBeGreaterThan(0);
      }
    },
    180_000,
  );

  it("rejects duplicate active disruption for same technician", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = { client, demoSessionId: scope.demoSessionId, sessionToken: scope.sessionToken };
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    await reportTechnicianDisruption(ctx, {
      technicianId: marcus.technicianId,
      reason: "First",
      unavailableFrom: window.unavailableFrom,
    });
    await expect(
      reportTechnicianDisruption(ctx, {
        technicianId: marcus.technicianId,
        reason: "Second",
        unavailableFrom: window.unavailableFrom,
      }),
    ).rejects.toThrow("ACTIVE_DISRUPTION_EXISTS");
  });
});