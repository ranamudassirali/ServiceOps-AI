import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import {
  getCustomerAppointmentForSession,
  listCustomerAppointmentsForSession,
} from "@/lib/customer/customer-appointments";
import { runBookingPreparationWorkflow } from "@/lib/workflows/booking-preparation";
import { runBookingConfirmation } from "@/lib/workflows/booking-confirmation";
import { augmentCustomerRequestWithDemoProfile } from "@/lib/customer/request-augment";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";
import type { CustomerRow } from "@/types/database";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);
const mockLlm =
  (process.env.LLM_EXECUTION_MODE ?? "mock") === "mock" &&
  (process.env.LLM_LIVE_ENABLED ?? "false") !== "true";

async function createIsolatedDemoSession(): Promise<string> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "customer-appointments-test" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session insert failed");
  await seedTexasComfortHvac(client, data.id);
  await client
    .from("demo_sessions")
    .update({ initialized_at: new Date().toISOString() })
    .eq("id", data.id);
  return data.id;
}

async function deleteDemoSession(demoSessionId: string): Promise<void> {
  const client = requireServiceSupabase();
  await client.from("demo_sessions").delete().eq("id", demoSessionId);
}

async function loadCustomerByEmail(demoSessionId: string, email: string): Promise<CustomerRow> {
  const client = requireServiceSupabase();
  const { data, error } = await client
    .from("customers")
    .select("*")
    .eq("demo_session_id", demoSessionId)
    .eq("email", email)
    .single();
  if (error || !data) throw new Error(error?.message ?? `missing ${email}`);
  return data as CustomerRow;
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured || !mockLlm)("Customer appointments (mock LLM)", () => {
  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("lists seeded and portal-booked appointments for the demo customer", async () => {
    const demoSessionId = await createIsolatedDemoSession();
    createdSessionIds.push(demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomerByEmail(
      demoSessionId,
      "customer1@demo-texascomfort.example",
    );

    const before = await listCustomerAppointmentsForSession(client, demoSessionId, customer1.id, "all");
    expect(before.appointments.length).toBeGreaterThan(0);
    const seededCount = before.appointments.length;

    const prep = await runBookingPreparationWorkflow(
      client,
      { demoSessionId, sessionToken: "test" },
      {
        customerRequest: augmentCustomerRequestWithDemoProfile(
          customer1,
          "AC diagnostic next week morning please",
        ),
      },
      { portalCustomerId: customer1.id, bookingChannel: "customer_portal" },
    );
    expect(prep.status).toBe("awaiting_confirmation");

    const confirm = await runBookingConfirmation(client, { demoSessionId, sessionToken: "test" }, prep.runId, {
      customerConfirmed: true,
      idempotencyKey: "appt-list-portal-12345678",
    });
    expect(confirm.ok).toBe(true);

    const after = await listCustomerAppointmentsForSession(client, demoSessionId, customer1.id, "all");
    expect(after.appointments.length).toBe(seededCount + 1);
    if (confirm.ok) {
      expect(after.appointments.some((a) => a.id === confirm.appointmentId)).toBe(true);
    }
  });

  it("includes operations desk booking for the same customer", async () => {
    const demoSessionId = await createIsolatedDemoSession();
    createdSessionIds.push(demoSessionId);
    const client = requireServiceSupabase();
    const customer2 = await loadCustomerByEmail(
      demoSessionId,
      "customer2@demo-texascomfort.example",
    );

    const opsRequest =
      DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")?.text.replace(
        "customer1@demo-texascomfort.example",
        customer2.email,
      ) ??
      augmentCustomerRequestWithDemoProfile(customer2, "AC diagnostic next week morning");

    const prep = await runBookingPreparationWorkflow(
      client,
      { demoSessionId, sessionToken: "test" },
      { customerRequest: opsRequest },
      { bookingChannel: "operations" },
    );
    expect(prep.state.proposal?.customerId).toBe(customer2.id);

    const confirm = await runBookingConfirmation(client, { demoSessionId, sessionToken: "test" }, prep.runId, {
      customerConfirmed: true,
      idempotencyKey: "appt-list-ops-12345678",
    });
    expect(confirm.ok).toBe(true);

    const list = await listCustomerAppointmentsForSession(client, demoSessionId, customer2.id, "all");
    if (confirm.ok) {
      expect(list.appointments.some((a) => a.id === confirm.appointmentId)).toBe(true);
    }
  });

  it("rejects cross-customer appointment detail access", async () => {
    const demoSessionId = await createIsolatedDemoSession();
    createdSessionIds.push(demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomerByEmail(
      demoSessionId,
      "customer1@demo-texascomfort.example",
    );
    const customer2 = await loadCustomerByEmail(
      demoSessionId,
      "customer2@demo-texascomfort.example",
    );

    const { data: foreignAppt } = await client
      .from("appointments")
      .select("id")
      .eq("demo_session_id", demoSessionId)
      .eq("customer_id", customer2.id)
      .limit(1)
      .maybeSingle();
    expect(foreignAppt?.id).toBeTruthy();

    const denied = await getCustomerAppointmentForSession(
      client,
      demoSessionId,
      customer1.id,
      foreignAppt!.id,
    );
    expect(denied).toBeNull();
  });

  it("rejects cross-session appointment access", async () => {
    const sessionA = await createIsolatedDemoSession();
    const sessionB = await createIsolatedDemoSession();
    createdSessionIds.push(sessionA, sessionB);
    const client = requireServiceSupabase();
    const customerA = await loadCustomerByEmail(sessionA, "customer1@demo-texascomfort.example");
    const customerB = await loadCustomerByEmail(sessionB, "customer1@demo-texascomfort.example");

    const { data: apptA } = await client
      .from("appointments")
      .select("id")
      .eq("demo_session_id", sessionA)
      .eq("customer_id", customerA.id)
      .limit(1)
      .maybeSingle();
    expect(apptA?.id).toBeTruthy();

    const denied = await getCustomerAppointmentForSession(
      client,
      sessionB,
      customerB.id,
      apptA!.id,
    );
    expect(denied).toBeNull();
  });

  it("reflects recovery-style reassignment on the appointment row", async () => {
    const demoSessionId = await createIsolatedDemoSession();
    createdSessionIds.push(demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomerByEmail(
      demoSessionId,
      "customer1@demo-texascomfort.example",
    );

    const { data: appt } = await client
      .from("appointments")
      .select("id, technician_id, scheduled_start, scheduled_end")
      .eq("demo_session_id", demoSessionId)
      .eq("customer_id", customer1.id)
      .limit(1)
      .single();
    if (!appt) throw new Error("missing appointment");

    const { data: otherTech } = await client
      .from("technicians")
      .select("id, full_name")
      .eq("demo_session_id", demoSessionId)
      .neq("id", appt.technician_id)
      .limit(1)
      .single();
    if (!otherTech) throw new Error("missing technician");

    const newStart = new Date(new Date(appt.scheduled_start).getTime() + 3_600_000).toISOString();
    const newEnd = new Date(new Date(appt.scheduled_end).getTime() + 3_600_000).toISOString();

    await client
      .from("appointments")
      .update({
        technician_id: otherTech.id,
        scheduled_start: newStart,
        scheduled_end: newEnd,
        status: "rescheduled",
      })
      .eq("id", appt.id)
      .eq("demo_session_id", demoSessionId);

    const detail = await getCustomerAppointmentForSession(
      client,
      demoSessionId,
      customer1.id,
      appt.id,
    );
    expect(detail?.technicianName).toBe(otherTech.full_name);
    expect(new Date(detail!.scheduledStart).getTime()).toBe(new Date(newStart).getTime());
    expect(detail?.status).toBe("rescheduled");
  });

  it("returns different lists when switching customer profiles", async () => {
    const demoSessionId = await createIsolatedDemoSession();
    createdSessionIds.push(demoSessionId);
    const client = requireServiceSupabase();
    const customer1 = await loadCustomerByEmail(
      demoSessionId,
      "customer1@demo-texascomfort.example",
    );
    const customer2 = await loadCustomerByEmail(
      demoSessionId,
      "customer2@demo-texascomfort.example",
    );

    const list1 = await listCustomerAppointmentsForSession(client, demoSessionId, customer1.id, "all");
    const list2 = await listCustomerAppointmentsForSession(client, demoSessionId, customer2.id, "all");

    const overlap = list1.appointments.filter((a) => list2.appointments.some((b) => b.id === a.id));
    expect(overlap).toHaveLength(0);
  });
});