import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";
import * as duplicateBooking from "@/lib/workflows/duplicate-booking";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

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
    .insert({ session_token: sessionToken, label: "dup-validation-unavailable" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session insert failed");
  await seedTexasComfortHvac(client, data.id);
  return { demoSessionId: data.id, sessionToken };
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)("Duplicate validation unavailable (integration)", () => {
  afterAll(async () => {
    const client = requireServiceSupabase();
    for (const id of createdSessionIds) {
      await client.from("demo_sessions").delete().eq("id", id);
    }
  });

  it("blocks confirmation when duplicate lookup is unavailable", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();

    const prep = await runBookingPreparationWorkflow(client, scope, {
      customerRequest: DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")!.text,
    });
    expect(prep.status).toBe("awaiting_confirmation");

    vi.spyOn(duplicateBooking, "findDuplicateCustomerServiceBooking").mockResolvedValue({
      status: "unavailable",
      code: "DUPLICATE_VALIDATION_UNAVAILABLE",
      message: "simulated lookup failure",
      retryable: true,
    });

    const confirm = await runBookingConfirmation(client, scope, prep.runId, {
      customerConfirmed: true,
      idempotencyKey: "dup-unavail-12345678",
    });

    expect(confirm.ok).toBe(false);
    if (!confirm.ok) {
      expect(confirm.code).toBe("DUPLICATE_VALIDATION_UNAVAILABLE");
    }

    const row = await client
      .from("workflow_runs")
      .select("status")
      .eq("id", prep.runId)
      .single();
    expect(row.data?.status).toBe("awaiting_confirmation");
    vi.restoreAllMocks();
  });
});