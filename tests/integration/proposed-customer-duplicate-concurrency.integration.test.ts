import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";
import { augmentCustomerRequestWithDemoProfile } from "@/lib/customer/request-augment";
import type { CustomerRow } from "@/types/database";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

/** Guard is absent until the unverified draft in docs/proposed-migrations is applied on a throwaway DB. */
async function rpcHasCustomerDuplicateGuard(): Promise<boolean> {
  const client = requireServiceSupabase();
  const { error } = await client.rpc("serviceops_address_match_key" as never, {
    p_address: { line1: "1 Main", city: "Dallas", state: "TX", postalCode: "75201" },
  } as never);
  return !error;
}

async function createSession() {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "proposed-dup-concurrency" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session");
  await seedTexasComfortHvac(client, data.id);
  return { demoSessionId: data.id, sessionToken, client };
}

const sessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)(
  "Proposed RPC customer duplicate concurrency (requires unapplied draft migration)",
  () => {
  afterAll(async () => {
    const client = requireServiceSupabase();
    for (const id of sessionIds) {
      await client.from("demo_sessions").delete().eq("id", id);
    }
  });

  it("parallel confirms leave at most one customer overlap when RPC guard is deployed", async (ctx) => {
    const deployed = await rpcHasCustomerDuplicateGuard();
    if (!deployed) {
      ctx.skip();
      return;
    }

    const scope = await createSession();
    sessionIds.push(scope.demoSessionId);
    const { data: customer2 } = await scope.client
      .from("customers")
      .select("*")
      .eq("demo_session_id", scope.demoSessionId)
      .eq("email", "customer2@demo-texascomfort.example")
      .single();
    if (!customer2) throw new Error("customer2 missing");

    const request = augmentCustomerRequestWithDemoProfile(
      customer2 as CustomerRow,
      "Schedule duct cleaning next week morning at home",
    );

    const prep1 = await runBookingPreparationWorkflow(
      scope.client,
      scope,
      { customerRequest: request, serviceCode: "DUCT_CLEAN" },
      { portalCustomerId: customer2.id, bookingChannel: "customer_portal" },
    );
    const prep2 = await runBookingPreparationWorkflow(
      scope.client,
      scope,
      { customerRequest: request, serviceCode: "DUCT_CLEAN" },
      { portalCustomerId: customer2.id, bookingChannel: "customer_portal" },
    );

    expect(prep1.status).toBe("awaiting_confirmation");
    expect(prep2.status).toBe("awaiting_confirmation");

    const [c1, c2] = await Promise.all([
      runBookingConfirmation(scope.client, scope, prep1.runId, {
        customerConfirmed: true,
        idempotencyKey: "prop-dup-a-12345678",
      }),
      runBookingConfirmation(scope.client, scope, prep2.runId, {
        customerConfirmed: true,
        idempotencyKey: "prop-dup-b-12345678",
      }),
    ]);

    const successes = [c1, c2].filter((r) => r.ok);
    expect(successes.length).toBe(1);

    const { count } = await scope.client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId)
      .eq("customer_id", customer2.id)
      .eq("service_id", prep1.state.proposal?.serviceId ?? "");

    expect(count).toBeLessThanOrEqual(1);
  });
});