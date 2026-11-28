import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { invokeConfirmWorkflowBooking } from "@/lib/db/booking-rpc";
import { probeConfirmWorkflowBookingRpc } from "@/lib/db/confirm-booking-rpc-probe";
import { seedTexasComfortHvac, TEXAS_COMFORT_SEED_EXPECTATIONS } from "@/lib/db/seed/texas-comfort";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";
import { getWorkflowRun } from "@/lib/workflows/persistence";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

async function createIsolatedDemoSession(): Promise<{
  demoSessionId: string;
  sessionToken: string;
}> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "booking-confirm-test" })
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
  const client = requireServiceSupabase();
  await client.from("demo_sessions").delete().eq("id", demoSessionId);
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)("Phase 4 transactional booking (integration)", () => {
  beforeAll(async () => {
    const probe = await probeConfirmWorkflowBookingRpc(requireServiceSupabase());
    if (!probe.available) {
      throw new Error(
        `confirm_workflow_booking unavailable (${probe.kind}): ${JSON.stringify(probe.sanitized)}`,
      );
    }
  });

  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("RPC availability probe returns a business response (not PostgREST discovery error)", async () => {
    const probe = await probeConfirmWorkflowBookingRpc(requireServiceSupabase());
    expect(probe.available).toBe(true);
    expect(probe.kind).toBe("business_response");
    expect(probe.businessCode).toBe("INVALID_INPUT");
  });

  it(
    "successful transactional appointment booking",
    async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const client = requireServiceSupabase();

      const prep = await runBookingPreparationWorkflow(client, scope, {
        customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
      });
      expect(prep.status).toBe("awaiting_confirmation");

      const idem = `test-${prep.runId.slice(0, 8)}-${randomBytes(4).toString("hex")}`;
      const first = await runBookingConfirmation(client, scope, prep.runId, {
        customerConfirmed: true,
        idempotencyKey: idem,
      });
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.appointmentId).toBeTruthy();

      const row = await getWorkflowRun(client, prep.runId, scope.demoSessionId);
      expect(row?.status).toBe("completed");

      const { count } = await client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("demo_session_id", scope.demoSessionId)
        .eq("related_entity_id", first.appointmentId);
      expect(count).toBe(1);

      const apptCount = await client
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .eq("demo_session_id", scope.demoSessionId);
      expect(apptCount.count).toBe(TEXAS_COMFORT_SEED_EXPECTATIONS.appointments + 1);
    },
    120_000,
  );

  it("duplicate and concurrent confirmation are idempotent", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();

    const prep = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
    });
    const idem = `dup-${prep.runId.slice(0, 8)}`;
    const [a, b] = await Promise.all([
      runBookingConfirmation(client, scope, prep.runId, { customerConfirmed: true, idempotencyKey: idem }),
      runBookingConfirmation(client, scope, prep.runId, { customerConfirmed: true, idempotencyKey: idem }),
    ]);

    const ok = [a, b].filter((r) => r.ok);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const appointmentId = ok[0]!.appointmentId;
    expect(ok.every((r) => r.appointmentId === appointmentId)).toBe(true);

    const { count } = await client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId)
      .eq("id", appointmentId!);
    expect(count).toBe(1);
  }, 120_000);

  it("explicit confirmation required", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const prep = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
    });
    const res = await runBookingConfirmation(client, scope, prep.runId, {
      customerConfirmed: false,
      idempotencyKey: "no-confirm-12345678",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFIRMATION_REQUIRED");
  }, 120_000);

  it("cross-session confirmation rejected", async () => {
    const scopeA = await createIsolatedDemoSession();
    const scopeB = await createIsolatedDemoSession();
    createdSessionIds.push(scopeA.demoSessionId, scopeB.demoSessionId);
    const client = requireServiceSupabase();

    const prep = await runBookingPreparationWorkflow(client, scopeA, {
      customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
    });

    const rpc = await invokeConfirmWorkflowBooking(client, {
      demoSessionId: scopeB.demoSessionId,
      workflowRunId: prep.runId,
      idempotencyKey: "cross-session-123456",
      customerConfirmed: true,
    });
    expect(rpc.ok).toBe(false);
    if (!rpc.ok) expect(rpc.code).toBe("NOT_FOUND");
  }, 120_000);
});