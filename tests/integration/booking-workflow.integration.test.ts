import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { loadWorkflowTimeline } from "@/lib/workflows/persistence";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";
import { triageOutputSchema } from "@/lib/agents/schemas";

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
    .insert({ session_token: sessionToken, label: "booking-workflow-test" })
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

function requestText(id: (typeof DEMO_EXAMPLE_REQUESTS)[number]["id"]): string {
  const row = DEMO_EXAMPLE_REQUESTS.find((r) => r.id === id);
  if (!row) throw new Error(`missing demo request ${id}`);
  return row.text;
}

describe.skipIf(!configured || !mockLlm)("Booking preparation workflow (mock LLM + Supabase)", () => {
  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it(
    "regression: triage output is present before proposal assembly (serviceCode)",
    async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();

    const result = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: requestText("ac_booking"),
    });

    expect(triageOutputSchema.safeParse(result.state.triage).success).toBe(true);
    expect(result.state.triage?.serviceCode).toBe("AC_DIAG");
    expect(result.status).toBe("awaiting_confirmation");
    expect(result.state.proposal?.serviceCode).toBe("AC_DIAG");
    expect(result.state.proposal?.quotedPriceCents).toBe(8900);
    expect(result.state.proposal?.booked).toBe(false);
    expect(result.state.executionMode).toBe("mock");

    const timeline = await loadWorkflowTimeline(client, result.runId, scope.demoSessionId);
    expect(timeline.steps.length).toBeGreaterThan(3);
    const toolNames = timeline.tools.map((t) => t.tool_name);
    expect(toolNames).toContain("findCustomer");
    expect(toolNames).toContain("getServiceDetails");
    expect(toolNames).toContain("calculateServiceQuote");
    expect(toolNames).toContain("getAvailableSlots");
    expect(toolNames).toContain("getEligibleTechnicians");
    expect(toolNames).toContain("rankEligibleTechnicians");
    expect(toolNames).toContain("validateBooking");
    const orchestratorLogged = timeline.tools.filter(
      (t) => (t.result_json as { invokedBy?: string })?.invokedBy === "orchestrator",
    );
    expect(orchestratorLogged.length).toBeGreaterThanOrEqual(5);

    const slotStart = result.state.proposal?.slotStart;
    expect(slotStart).toBeTruthy();
    const ref = new Date(result.state.referenceDateIso);
    const minNextWeek = new Date(ref.getTime() + 6 * 24 * 3_600_000);
    expect(new Date(slotStart!).getTime()).toBeGreaterThanOrEqual(minNextWeek.getTime());

    const apptCountAfter = await client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId);
    expect(apptCountAfter.count).toBe(40);
    },
    240_000,
  );

  it("scenario: insufficient information requests clarification", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const result = await runBookingPreparationWorkflow(requireServiceSupabase(), scope, {
      customerRequest: requestText("insufficient_info"),
    });
    expect(result.status).toBe("awaiting_clarification");
    expect(result.state.clarificationQuestion).toBeTruthy();
  });

  it(
    "scenario: hard-to-serve window escalates or fails honestly",
    async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const result = await runBookingPreparationWorkflow(requireServiceSupabase(), scope, {
        customerRequest: requestText("no_qualified_tech"),
      });
      expect(["escalated", "failed", "awaiting_confirmation"]).toContain(result.status);
    },
    240_000,
  );

  it("scenario: gas leak triggers safety escalation", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const result = await runBookingPreparationWorkflow(requireServiceSupabase(), scope, {
      customerRequest: requestText("safety_hazard"),
    });
    expect(result.status).toBe("escalated");
    expect(result.state.safety?.hazardous).toBe(true);
  });

  it(
    "scenario: supervisor replan fixture reaches confirmation",
    async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const result = await runBookingPreparationWorkflow(requireServiceSupabase(), scope, {
        customerRequest: requestText("supervisor_reject_fixture"),
      });
      expect(result.status).toBe("awaiting_confirmation");
      expect(result.state.replanAttempts).toBeGreaterThanOrEqual(1);
      expect(result.state.supervisorHistory.some((s) => s.decision === "reject")).toBe(true);
    },
    240_000,
  );
});