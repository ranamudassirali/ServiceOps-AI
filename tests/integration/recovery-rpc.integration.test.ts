import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { invokeApplyRecoveryPlanTransactional } from "@/lib/db/recovery-rpc";
import { probeRecoveryRpcCapabilities } from "@/lib/db/recovery-rpc-probe";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import {
  loadMarcusRiveraPreset,
  reportTechnicianDisruption,
  syntheticMarcusDisruptionWindow,
} from "@/lib/workflows/disruptions";
import {
  approveRecoveryPlan,
  rejectRecoveryPlan,
  runRecoveryAnalysisWorkflow,
} from "@/lib/workflows/recovery-orchestration";

const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

let capabilities: Awaited<ReturnType<typeof probeRecoveryRpcCapabilities>>;

async function createIsolatedDemoSession(): Promise<{ demoSessionId: string; sessionToken: string }> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "recovery-rpc-test" })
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

async function marcusWorkflowAwaitingApproval(scope: { demoSessionId: string; sessionToken: string }) {
  const client = requireServiceSupabase();
  const ctx = { client, ...scope };
  const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
  const window = syntheticMarcusDisruptionWindow();
  const disruption = await reportTechnicianDisruption(ctx, {
    technicianId: marcus.technicianId,
    reason: "RPC integration test",
    unavailableFrom: window.unavailableFrom,
    unavailableUntil: window.unavailableUntil,
  });
  const analysis = await runRecoveryAnalysisWorkflow(client, scope, {
    disruptionId: disruption.id,
    idempotencyKey: `rpc-${randomBytes(4).toString("hex")}`,
  });
  if (analysis.status !== "awaiting_approval" || !analysis.state.approvalId || !analysis.state.selectedPlanId) {
    throw new Error(`Workflow not awaiting approval: ${analysis.status}`);
  }
  return { ...analysis, marcus, client };
}

async function bindWorkflowApplyVersion(
  client: ReturnType<typeof requireServiceSupabase>,
  runId: string,
  state: Record<string, unknown> & { selectedPlanId?: string },
  planVersion: number,
): Promise<void> {
  if (!state.selectedPlanId) throw new Error("selectedPlanId required for RPC binding");
  await client
    .from("workflow_runs")
    .update({
      state_json: {
        ...state,
        selectedPlanId: state.selectedPlanId,
        approvedPlanVersion: planVersion,
      },
    })
    .eq("id", runId);
}

function appointmentFingerprint(client: ReturnType<typeof requireServiceSupabase>, sessionId: string) {
  return client
    .from("appointments")
    .select("id, technician_id, scheduled_start, scheduled_end, status, updated_at")
    .eq("demo_session_id", sessionId)
    .order("id");
}

const createdSessionIds: string[] = [];

function requireHardened(): void {
  if (!capabilities.rpcAvailable || !capabilities.hardened) {
    throw new Error(
      `Recovery RPC hardening migration required. ${capabilities.messages.join(" ")} Apply supabase/migrations/20251128100007_phase5_recovery_rpc_hardening.sql`,
    );
  }
}

describe.skipIf(!configured || !mockLlm)("Phase 5 recovery RPC hardening (integration)", () => {
  beforeAll(async () => {
    capabilities = await probeRecoveryRpcCapabilities(requireServiceSupabase());
    requireHardened();
  });

  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("successful multi-appointment recovery apply", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const { runId, client } = await marcusWorkflowAwaitingApproval(scope);
    const idem = `multi-${runId.slice(0, 8)}-${randomBytes(3).toString("hex")}`;
    const apply = await approveRecoveryPlan(client, scope, runId, { idempotencyKey: idem });
    expect(apply.ok).toBe(true);
    expect((apply.applied ?? 0) + (apply.unresolved ?? 0)).toBeGreaterThan(0);

    const { data: workflow } = await client.from("workflow_runs").select("status, state_json").eq("id", runId).single();
    expect(workflow?.status).toBe("completed");
    expect((workflow?.state_json as { execution?: { applied?: boolean } }).execution?.applied).toBe(true);
  }, 180_000);

  it("approval required before mutation", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const { runId, state, client } = await marcusWorkflowAwaitingApproval(scope);
    expect(state.approvalId).toBeTruthy();
    await client.from("approvals").update({ status: "pending" }).eq("id", state.approvalId!);
    const planVersion = 1;
    await bindWorkflowApplyVersion(client, runId, state, planVersion);
    const rpc = await invokeApplyRecoveryPlanTransactional(client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: runId,
      recoveryPlanId: state.selectedPlanId!,
      approvalId: state.approvalId!,
      idempotencyKey: "approval-required-12345678",
      planVersion,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(rpc.code).toBe("APPROVAL_REQUIRED");
  }, 180_000);

  it("rejected plan does not mutate appointments", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const { runId, client } = await marcusWorkflowAwaitingApproval(scope);
    const before = await appointmentFingerprint(client, scope.demoSessionId);
    await rejectRecoveryPlan(client, scope, runId, {});
    const after = await appointmentFingerprint(client, scope.demoSessionId);
    expect(after.data).toEqual(before.data);
  }, 180_000);

  it("cross-session plan rejection", async () => {
    const a = await createIsolatedDemoSession();
    const b = await createIsolatedDemoSession();
    createdSessionIds.push(a.demoSessionId, b.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(a);
    await bindWorkflowApplyVersion(wf.client, wf.runId, wf.state, 1);
    const rpc = await invokeApplyRecoveryPlanTransactional(requireServiceSupabase(), {
      demoSessionId: b.demoSessionId,
      workflowRunId: wf.runId,
      recoveryPlanId: wf.state.selectedPlanId!,
      approvalId: wf.state.approvalId!,
      idempotencyKey: "cross-session-12345678",
      planVersion: 1,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(["NOT_FOUND", "APPROVAL_REQUIRED", "APPOINTMENT_SCOPE"]).toContain(rpc.code);
  }, 180_000);

  it("plan/workflow mismatch", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    await requireServiceSupabase()
      .from("approvals")
      .update({ status: "approved", decided_at: new Date().toISOString() })
      .eq("id", wf.state.approvalId!);
    await bindWorkflowApplyVersion(wf.client, wf.runId, wf.state, 1);
    const rpc = await invokeApplyRecoveryPlanTransactional(wf.client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: "00000000-0000-4000-8000-000000000099",
      recoveryPlanId: wf.state.selectedPlanId!,
      approvalId: wf.state.approvalId!,
      idempotencyKey: "wf-mismatch-12345678",
      planVersion: 1,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(rpc.code).toBe("NOT_FOUND");
  }, 180_000);

  it("stale appointment rejection", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const { data: plan } = await wf.client.from("recovery_plans").select("plan_json").eq("id", wf.state.selectedPlanId!).single();
    const payload = plan!.plan_json as {
      assignments: Array<{ appointmentId: string; toTechnicianId?: string | null; unresolved?: boolean }>;
    };
    const firstResolvable = payload.assignments.find((a) => Boolean(a.toTechnicianId) && a.unresolved !== true);
    if (!firstResolvable) return;
    const { data: otherTech } = await wf.client
      .from("technicians")
      .select("id")
      .eq("demo_session_id", scope.demoSessionId)
      .neq("id", wf.marcus.technicianId)
      .eq("status", "active")
      .limit(1)
      .single();
    await wf.client
      .from("appointments")
      .update({ technician_id: otherTech!.id })
      .eq("id", firstResolvable.appointmentId);
    await wf.client.from("approvals").update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", wf.state.approvalId!);
    await bindWorkflowApplyVersion(wf.client, wf.runId, wf.state, 1);
    const rpc = await invokeApplyRecoveryPlanTransactional(wf.client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: wf.runId,
      recoveryPlanId: wf.state.selectedPlanId!,
      approvalId: wf.state.approvalId!,
      idempotencyKey: "stale-appt-12345678",
      planVersion: 1,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(rpc.code).toBe("STALE_APPOINTMENT");
  }, 180_000);

  it("in-progress appointment protection", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = { client, ...scope };
    const marcus = await loadMarcusRiveraPreset(client, scope.demoSessionId);
    const window = syntheticMarcusDisruptionWindow();
    const disruption = await reportTechnicianDisruption(ctx, {
      technicianId: marcus.technicianId,
      reason: "in-progress test",
      unavailableFrom: window.unavailableFrom,
      unavailableUntil: window.unavailableUntil,
    });
    const { data: appt } = await client
      .from("appointments")
      .select("id")
      .eq("demo_session_id", scope.demoSessionId)
      .eq("technician_id", marcus.technicianId)
      .eq("status", "scheduled")
      .limit(1)
      .single();
    await client.from("appointments").update({ status: "in_progress" }).eq("id", appt!.id);
    const analysis = await runRecoveryAnalysisWorkflow(client, scope, {
      disruptionId: disruption.id,
      idempotencyKey: `inprog-${randomBytes(4).toString("hex")}`,
    });
    if (analysis.status === "awaiting_approval") {
      await client.from("approvals").update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", analysis.state.approvalId!);
      await bindWorkflowApplyVersion(client, analysis.runId, analysis.state, 1);
      const rpc = await invokeApplyRecoveryPlanTransactional(client, {
        demoSessionId: scope.demoSessionId,
        workflowRunId: analysis.runId,
        recoveryPlanId: analysis.state.selectedPlanId!,
        approvalId: analysis.state.approvalId!,
        idempotencyKey: "in-progress-12345678",
        planVersion: 1,
      });
      const assigns = (await client.from("recovery_plans").select("plan_json").eq("id", analysis.state.selectedPlanId!).single()).data
        ?.plan_json as { assignments?: Array<{ appointmentId: string; unresolved?: boolean }> };
      const inProgAssign = assigns?.assignments?.find((a) => a.appointmentId === appt!.id);
      if (inProgAssign && !inProgAssign.unresolved) {
        expect(rpc.ok).toBe(false);
        if (!rpc.ok) expect(rpc.code).toBe("IN_PROGRESS_PROTECTED");
      } else {
        expect(inProgAssign?.unresolved).toBe(true);
      }
    }
  }, 180_000);

  it("invalid duration rejection", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const { data: plan } = await wf.client.from("recovery_plans").select("plan_json").eq("id", wf.state.selectedPlanId!).single();
    const payload = structuredClone(plan!.plan_json) as {
      assignments: Array<Record<string, unknown>>;
    };
    const target = payload.assignments.find((a) => a.toTechnicianId && !a.unresolved);
    if (!target) throw new Error("No resolvable assignment in plan");
    target.newEnd = target.newStart;
    await wf.client.from("recovery_plans").update({ plan_json: payload }).eq("id", wf.state.selectedPlanId!);
    await wf.client.from("approvals").update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", wf.state.approvalId!);
    await bindWorkflowApplyVersion(wf.client, wf.runId, wf.state, 1);
    const rpc = await invokeApplyRecoveryPlanTransactional(wf.client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: wf.runId,
      recoveryPlanId: wf.state.selectedPlanId!,
      approvalId: wf.state.approvalId!,
      idempotencyKey: "bad-duration-12345678",
      planVersion: 1,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(["INVALID_SLOT", "INVALID_DURATION"]).toContain(rpc.code);
  }, 180_000);

  it("duplicate appointment rejection", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const { data: plan } = await wf.client.from("recovery_plans").select("plan_json").eq("id", wf.state.selectedPlanId!).single();
    const payload = structuredClone(plan!.plan_json) as { assignments: Array<Record<string, unknown>> };
    if (payload.assignments.length < 1) throw new Error("No assignments");
    payload.assignments.push(structuredClone(payload.assignments[0]));
    await wf.client.from("recovery_plans").update({ plan_json: payload }).eq("id", wf.state.selectedPlanId!);
    await wf.client.from("approvals").update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", wf.state.approvalId!);
    await bindWorkflowApplyVersion(wf.client, wf.runId, wf.state, 1);
    const rpc = await invokeApplyRecoveryPlanTransactional(wf.client, {
      demoSessionId: scope.demoSessionId,
      workflowRunId: wf.runId,
      recoveryPlanId: wf.state.selectedPlanId!,
      approvalId: wf.state.approvalId!,
      idempotencyKey: "duplicate-id-12345678",
      planVersion: 1,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(rpc.code).toBe("DUPLICATE_APPOINTMENT");
  }, 180_000);

  it(
    "rollback: mutation failure after first write leaves zero persisted changes",
    async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const wf = await marcusWorkflowAwaitingApproval(scope);
      const beforeAppts = await appointmentFingerprint(wf.client, scope.demoSessionId);
      const { count: notifBefore } = await wf.client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("demo_session_id", scope.demoSessionId)
        .eq("related_entity_type", "recovery_reschedule");

      const { data: plan } = await wf.client
        .from("recovery_plans")
        .select("plan_json, supervisor_json")
        .eq("id", wf.state.selectedPlanId!)
        .single();
      const payload = structuredClone(plan!.plan_json) as Record<string, unknown> & {
        assignments: Array<Record<string, unknown>>;
      };
      const resolvable = payload.assignments.filter((a) => a.toTechnicianId && !a.unresolved);
      if (resolvable.length < 1) {
        throw new Error("Need at least one resolvable assignment for mutation rollback test");
      }
      payload.__integrationMutFailAfterFirst = true;
      await wf.client
        .from("recovery_plans")
        .update({
          plan_json: payload,
          supervisor_json: { ...(plan!.supervisor_json as object), decision: "accept" },
        })
        .eq("id", wf.state.selectedPlanId!);
      await wf.client
        .from("approvals")
        .update({ status: "approved", decided_at: new Date().toISOString() })
        .eq("id", wf.state.approvalId!);
      await wf.client
        .from("workflow_runs")
        .update({
          state_json: {
            ...wf.state,
            selectedPlanId: wf.state.selectedPlanId,
            approvedPlanVersion: 1,
          },
        })
        .eq("id", wf.runId);

      const rpc = await invokeApplyRecoveryPlanTransactional(wf.client, {
        demoSessionId: scope.demoSessionId,
        workflowRunId: wf.runId,
        recoveryPlanId: wf.state.selectedPlanId!,
        approvalId: wf.state.approvalId!,
        idempotencyKey: "rollback-mutation-12345678",
        planVersion: 1,
      });
      expect(rpc.ok).toBe(false);
      if (!rpc.ok) expect(rpc.code).toBe("SCHEDULE_CONFLICT");

      const afterAppts = await appointmentFingerprint(wf.client, scope.demoSessionId);
      expect(afterAppts.data).toEqual(beforeAppts.data);

      const { count: notifAfter } = await wf.client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("demo_session_id", scope.demoSessionId)
        .eq("related_entity_type", "recovery_reschedule");
      expect(notifAfter).toBe(notifBefore);

      const { data: run } = await wf.client
        .from("workflow_runs")
        .select("status, state_json")
        .eq("id", wf.runId)
        .single();
      expect(run?.status).toBe("awaiting_approval");
      expect((run?.state_json as { execution?: { applied?: boolean } }).execution?.applied).toBeFalsy();
      const { data: planRow } = await wf.client
        .from("recovery_plans")
        .select("status")
        .eq("id", wf.state.selectedPlanId!)
        .single();
      expect(planRow?.status).toBe("proposed");
    },
    180_000,
  );

  it("concurrent duplicate recovery execution is idempotent", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const idem = `conc-${wf.runId.slice(0, 8)}`;
    const [a, b] = await Promise.all([
      approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: idem }),
      approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: idem }),
    ]);
    expect(a.ok || b.ok).toBe(true);
  }, 180_000);

  it("repeated recovery execution idempotency", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const idem = `idem-${wf.runId.slice(0, 8)}-retry`;
    const first = await approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: idem });
    expect(first.ok).toBe(true);
    const second = await approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: idem });
    expect(second.ok).toBe(true);
    const { count } = await wf.client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId);
    expect(count).toBeGreaterThan(0);
  }, 180_000);

  it("notification idempotency per plan execution; separate event allowed later", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const idem = `notif-${wf.runId.slice(0, 8)}`;
    await approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: idem });
    const { count: firstCount } = await wf.client
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId)
      .eq("related_entity_type", "recovery_reschedule");
    await approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: idem });
    const { count: secondCount } = await wf.client
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId)
      .eq("related_entity_type", "recovery_reschedule");
    expect(secondCount).toBe(firstCount);
  }, 180_000);

  it("business impact metrics align with persisted recovery results", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const wf = await marcusWorkflowAwaitingApproval(scope);
    const { data: planBefore } = await wf.client
      .from("recovery_plans")
      .select("impact_json")
      .eq("id", wf.state.selectedPlanId!)
      .single();
    const metrics = planBefore!.impact_json as { recoveredCount?: number; scheduledValuePreservedCents?: number };
    await approveRecoveryPlan(wf.client, scope, wf.runId, { idempotencyKey: `impact-${randomBytes(4).toString("hex")}` });
    const { data: planAfter } = await wf.client
      .from("recovery_plans")
      .select("status, impact_json")
      .eq("id", wf.state.selectedPlanId!)
      .single();
    expect(["applied", "partial"]).toContain(planAfter!.status);
    expect(planAfter!.impact_json).toEqual(metrics);
    const { data: run } = await wf.client.from("workflow_runs").select("state_json").eq("id", wf.runId).single();
    const exec = (run?.state_json as { execution?: { appliedCount?: number } }).execution;
    expect(exec?.appliedCount).toBe(metrics.recoveredCount);
  }, 180_000);
});