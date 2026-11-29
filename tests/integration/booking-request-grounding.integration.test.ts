import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import type { CustomerRow } from "@/types/database";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

async function createSession() {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "grounding-test" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session");
  await seedTexasComfortHvac(client, data.id);
  return { demoSessionId: data.id, sessionToken, client };
}

const sessions: string[] = [];

describe.skipIf(!configured || !mockLlm)("Booking request grounding (mock LLM)", () => {
  afterAll(async () => {
    const client = requireServiceSupabase();
    for (const id of sessions) await client.from("demo_sessions").delete().eq("id", id);
  });

  it("prepares AC_PM for Demo Customer 2 by name with registered address", async () => {
    const scope = await createSession();
    sessions.push(scope.demoSessionId);
    const { data: customer2 } = await scope.client
      .from("customers")
      .select("*")
      .eq("demo_session_id", scope.demoSessionId)
      .eq("email", "customer2@demo-texascomfort.example")
      .single();
    if (!customer2) throw new Error("customer2 missing");

    const prep = await runBookingPreparationWorkflow(
      scope.client,
      scope,
      {
        customerRequest:
          "Demo Customer 2 needs AC preventive maintenance. Please find the next available qualified technician and prepare a booking proposal using the service catalogue price.",
      },
      { bookingChannel: "operations" },
    );

    expect(prep.state.proposal?.customerId).toBe(customer2.id);
    expect(prep.state.proposal?.serviceCode).toBe("AC_PM");
    expect(prep.state.proposal?.quotedPriceCents).toBe(14900);
    expect(prep.state.proposal?.address.line1).toBe((customer2 as CustomerRow).address_line1);
  });
});