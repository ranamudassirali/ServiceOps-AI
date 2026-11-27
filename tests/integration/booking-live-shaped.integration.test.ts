import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it, vi, afterEach } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import {
  continueBookingAfterClarification,
  runBookingPreparationWorkflow,
} from "@/lib/workflows/booking-preparation";
import { loadWorkflowTimeline } from "@/lib/workflows/persistence";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";
import * as provider from "@/lib/llm/provider";
import { completeWithMockProvider } from "@/lib/llm/mock-provider";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

async function createIsolatedDemoSession() {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "live-shaped-test" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session insert failed");
  await seedTexasComfortHvac(client, data.id);
  return { demoSessionId: data.id, sessionToken };
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)("Live-shaped booking workflow (mock provider overrides + Supabase)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const client = requireServiceSupabase();
    for (const id of createdSessionIds) {
      await client.from("demo_sessions").delete().eq("id", id);
    }
  });

  it("records listServiceCatalog during standard mock AC booking", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();

    const result = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
    });

    expect(result.status).toBe("awaiting_confirmation");
    const timeline = await loadWorkflowTimeline(client, result.runId, scope.demoSessionId);
    expect(timeline.tools.some((t) => t.tool_name === "listServiceCatalog")).toBe(true);
    expect(timeline.steps.some((s) => s.phase === "catalogue_grounding")).toBe(true);
  });

  it("normalizes invented AC_DIAGNOSTIC from triage provider output", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();

    vi.spyOn(provider, "completeLlm").mockImplementation(async (ctx, req) => {
      if (ctx.agentRole === "triage") {
        return {
          executionMode: "mock",
          model: req.model,
          finishReason: "stop",
          simulated: true,
          message: {
            role: "assistant",
            content: JSON.stringify({
              serviceCode: "AC_DIAGNOSTIC",
              urgency: "normal",
              priorityTier: "standard",
              decisionSummary: "AC diagnostic visit",
              requiredSkills: ["ac_diagnostic"],
              safetyFlags: [],
              policyKeys: [],
            }),
          },
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        };
      }
      return completeWithMockProvider(ctx, req);
    });

    const result = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
    });

    expect(result.state.triage?.serviceCode).toBe("AC_DIAG");
    expect(result.state.proposal?.serviceCode).toBe("AC_DIAG");
  });

  it(
    "resume after clarification on same run without second planner step",
    async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const client = requireServiceSupabase();

      const started = await runBookingPreparationWorkflow(client, scope, {
        customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "insufficient_info")!.text,
      });
      expect(started.status).toBe("awaiting_clarification");
      expect(started.state.clarificationQuestion).toContain("email");

      const continued = await continueBookingAfterClarification(
        client,
        scope,
        started.runId,
        "customer1@demo-texascomfort.example at 101 Main Street Dallas TX 75201 — AC not cooling upstairs, next week morning.",
      );

      expect(continued.runId).toBe(started.runId);
      expect(continued.status).toBe("awaiting_confirmation");
      const timeline = await loadWorkflowTimeline(client, started.runId, scope.demoSessionId);
      expect(timeline.steps.filter((s) => s.agent_name === "planner").length).toBe(1);
    },
    240_000,
  );
});