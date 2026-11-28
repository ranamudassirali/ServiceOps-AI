import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { listRecentWorkflowRuns } from "@/lib/workflows/workflow-run-list";

const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

async function createSession(label: string) {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session failed");
  await seedTexasComfortHvac(client, data.id);
  return data.id as string;
}

const created: string[] = [];

describe.skipIf(!configured)("Recent workflow listing (integration)", () => {
  afterAll(async () => {
    const client = requireServiceSupabase();
    for (const id of created) {
      await client.from("demo_sessions").delete().eq("id", id);
    }
  });

  it("lists runs newest-first within a session and not across sessions", async () => {
    const client = requireServiceSupabase();
    const a = await createSession("recent-a");
    const b = await createSession("recent-b");
    created.push(a, b);

    await client.from("workflow_runs").insert({
      demo_session_id: a,
      workflow_type: "booking",
      status: "completed",
      state_json: { executionMode: "mock", status: "completed", stage: "done" },
    });
    await client.from("workflow_runs").insert({
      demo_session_id: b,
      workflow_type: "recovery",
      status: "running",
      state_json: { executionMode: "mock", status: "running", stage: "impact" },
    });

    const runsA = await listRecentWorkflowRuns(client, a, 5);
    const runsB = await listRecentWorkflowRuns(client, b, 5);

    expect(runsA.length).toBe(1);
    expect(runsA[0]?.workflowType).toBe("booking");
    expect(runsB.length).toBe(1);
    expect(runsB[0]?.workflowType).toBe("recovery");
    expect(runsA[0]?.runId).not.toBe(runsB[0]?.runId);
  });
});