import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";
import { augmentCustomerRequestWithDemoProfile } from "@/lib/customer/request-augment";
import {
  assertCustomerPortalWorkflowAccess,
  CustomerPortalAccessError,
} from "@/lib/customer/workflow-access";
import type { CustomerRow } from "@/types/database";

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
    .insert({ session_token: sessionToken, label: "customer-portal-test" })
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

async function loadCustomer1(demoSessionId: string): Promise<CustomerRow> {
  const client = requireServiceSupabase();
  const { data, error } = await client
    .from("customers")
    .select("*")
    .eq("demo_session_id", demoSessionId)
    .eq("email", "customer1@demo-texascomfort.example")
    .single();
  if (error || !data) throw new Error(error?.message ?? "customer1 missing");
  return data as CustomerRow;
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)("Customer portal booking flow (mock LLM)", () => {
  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("books through portal-scoped workflow with transactional confirm", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomer1(scope.demoSessionId);

    const userMessage =
      "Our AC is not cooling upstairs. Can we get a diagnostic visit next week in the morning?";
    const customerRequest = augmentCustomerRequestWithDemoProfile(customer1, userMessage);

    const prep = await runBookingPreparationWorkflow(
      client,
      scope,
      { customerRequest },
      { portalCustomerId: customer1.id, bookingChannel: "customer_portal" },
    );

    expect(prep.state.portalCustomerId).toBe(customer1.id);
    expect(prep.status).toBe("awaiting_confirmation");
    expect(prep.state.proposal?.customerId).toBe(customer1.id);
    expect(prep.state.proposal?.booked).toBe(false);

    assertCustomerPortalWorkflowAccess(prep.state, customer1.id);

    const confirm = await runBookingConfirmation(client, scope, prep.runId, {
      customerConfirmed: true,
      idempotencyKey: "portal-confirm-12345678",
    });
    expect(confirm.ok).toBe(true);
    if (confirm.ok) {
      expect(confirm.appointmentId).toBeTruthy();
    }

    const { data: appt } = await client
      .from("appointments")
      .select("id, customer_id")
      .eq("demo_session_id", scope.demoSessionId)
      .eq("id", confirm.ok ? confirm.appointmentId! : "")
      .maybeSingle();
    expect(appt?.customer_id).toBe(customer1.id);
  });

  it("rejects confirmation for another demo customer profile", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomer1(scope.demoSessionId);
    const { data: customer2 } = await client
      .from("customers")
      .select("*")
      .eq("demo_session_id", scope.demoSessionId)
      .eq("email", "customer2@demo-texascomfort.example")
      .single();
    if (!customer2) throw new Error("customer2 missing");

    const prep = await runBookingPreparationWorkflow(
      client,
      scope,
      {
        customerRequest: augmentCustomerRequestWithDemoProfile(
          customer1,
          "AC diagnostic next week morning please",
        ),
      },
      { portalCustomerId: customer1.id, bookingChannel: "customer_portal" },
    );

    expect(() => assertCustomerPortalWorkflowAccess(prep.state, customer2.id)).toThrow(
      CustomerPortalAccessError,
    );
  });

  it("decline does not create an appointment", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomer1(scope.demoSessionId);

    const prep = await runBookingPreparationWorkflow(
      client,
      scope,
      {
        customerRequest: augmentCustomerRequestWithDemoProfile(
          customer1,
          "Need AC diagnostic next week morning",
        ),
      },
      { portalCustomerId: customer1.id, bookingChannel: "customer_portal" },
    );

    const before = await client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId);

    const decline = await runBookingConfirmation(client, scope, prep.runId, {
      customerConfirmed: false,
      idempotencyKey: "portal-decline-12345678",
      decline: true,
    });
    expect(decline.ok).toBe(true);

    const after = await client
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", scope.demoSessionId);

    expect(after.count).toBe(before.count);
  });

  it("terminates with DUPLICATE_CUSTOMER_APPOINTMENT when the same service slot overlaps", async () => {
    const scope = await createIsolatedDemoSession();
    createdSessionIds.push(scope.demoSessionId);
    const client = requireServiceSupabase();
    const { data: customer2, error: cErr } = await client
      .from("customers")
      .select("*")
      .eq("demo_session_id", scope.demoSessionId)
      .eq("email", "customer2@demo-texascomfort.example")
      .single();
    if (cErr || !customer2) throw new Error(cErr?.message ?? "customer2 missing");

    const ductRequest = augmentCustomerRequestWithDemoProfile(
      customer2 as CustomerRow,
      "Please schedule duct cleaning at our home next week in the morning.",
    );

    const prep1 = await runBookingPreparationWorkflow(
      client,
      scope,
      { customerRequest: ductRequest, serviceCode: "DUCT_CLEAN" },
      { portalCustomerId: customer2.id, bookingChannel: "customer_portal" },
    );
    expect(prep1.status).toBe("awaiting_confirmation");

    const confirm = await runBookingConfirmation(client, scope, prep1.runId, {
      customerConfirmed: true,
      idempotencyKey: "portal-duct-dup-12345678",
    });
    expect(confirm.ok).toBe(true);

    const prep2 = await runBookingPreparationWorkflow(
      client,
      scope,
      { customerRequest: ductRequest, serviceCode: "DUCT_CLEAN" },
      { portalCustomerId: customer2.id, bookingChannel: "customer_portal" },
    );
    expect(prep2.status).toBe("failed");
    expect(prep2.state.businessError?.code).toBe("DUPLICATE_CUSTOMER_APPOINTMENT");
    expect(prep2.state.businessError?.existingAppointmentId).toBeTruthy();

    expect(prep2.state.errors.some((e) => e.code === "DUPLICATE_CUSTOMER_APPOINTMENT")).toBe(true);

    const { data: steps } = await client
      .from("agent_steps")
      .select("phase, summary, output_json")
      .eq("workflow_run_id", prep2.runId)
      .eq("agent_name", "orchestrator");
    expect(
      (steps ?? []).some(
        (s) =>
          s.phase === "deterministic_validation" &&
          String(s.summary).includes("DUPLICATE_CUSTOMER_APPOINTMENT"),
      ),
    ).toBe(true);
  });
});