import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { getServiceSupabase, requireServiceSupabase } from "@/lib/db/client";

import { resetSessionSeedData } from "@/lib/db/reset-session-data";
import {
  seedTexasComfortHvac,
  TEXAS_COMFORT_SEED_EXPECTATIONS,
} from "@/lib/db/seed/texas-comfort";
import { createBooking, validateBooking } from "@/lib/tools/scheduling";
import type { ToolContext } from "@/lib/tools/context";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);

async function countSessionRows(
  table: string,
  demoSessionId: string,
): Promise<number> {
  const client = requireServiceSupabase();
  const { count, error } = await client
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("demo_session_id", demoSessionId);
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? 0;
}

async function createIsolatedDemoSession(): Promise<{
  demoSessionId: string;
  sessionToken: string;
}> {
  const client = requireServiceSupabase();
  const sessionToken = randomBytes(32).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "integration-test" })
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

function toolContext(demoSessionId: string): ToolContext {
  return {
    demoSessionId,
    sessionToken: "test",
    client: requireServiceSupabase(),
  };
}

const createdSessionIds: string[] = [];

describe.skipIf(!configured)("Supabase database integration", () => {
  afterAll(async () => {
    for (const id of createdSessionIds) {
      await deleteDemoSession(id);
    }
  });

  it("connects with service role (grants migration applied)", async () => {
    const client = getServiceSupabase();
    expect(client).not.toBeNull();
    const { error } = await client!.from("demo_sessions").select("id").limit(1);
    expect(error).toBeNull();
  });

  it("creates demo session with expected synthetic record counts", async () => {
    const session = await createIsolatedDemoSession();
    createdSessionIds.push(session.demoSessionId);

    expect(await countSessionRows("businesses", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.businesses,
    );
    expect(await countSessionRows("technicians", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.technicians,
    );
    expect(await countSessionRows("customers", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.customers,
    );
    expect(await countSessionRows("services", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.services,
    );
    expect(await countSessionRows("business_policies", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.policies,
    );
    expect(await countSessionRows("appointments", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.appointments,
    );
  });

  it("does not duplicate core records when initialized once", async () => {
    const session = await createIsolatedDemoSession();
    createdSessionIds.push(session.demoSessionId);
    const before = await countSessionRows("customers", session.demoSessionId);
    await expect(seedTexasComfortHvac(requireServiceSupabase(), session.demoSessionId)).rejects.toThrow();
    const after = await countSessionRows("customers", session.demoSessionId);
    expect(after).toBe(before);
  });

  it("isolates independent demo sessions", async () => {
    const a = await createIsolatedDemoSession();
    const b = await createIsolatedDemoSession();
    createdSessionIds.push(a.demoSessionId, b.demoSessionId);

    const client = requireServiceSupabase();
    const { data: customersA } = await client
      .from("customers")
      .select("id")
      .eq("demo_session_id", a.demoSessionId);
    const { data: customersB } = await client
      .from("customers")
      .select("id")
      .eq("demo_session_id", b.demoSessionId);

    const idsA = new Set((customersA ?? []).map((c) => c.id));
    const idsB = new Set((customersB ?? []).map((c) => c.id));
    for (const id of idsB) {
      expect(idsA.has(id)).toBe(false);
    }
  });

  it("resets session-scoped data without affecting another session", async () => {
    const keep = await createIsolatedDemoSession();
    const resetTarget = await createIsolatedDemoSession();
    createdSessionIds.push(keep.demoSessionId, resetTarget.demoSessionId);

    const client = requireServiceSupabase();
    await client.from("appointments").delete().eq("demo_session_id", resetTarget.demoSessionId);
    expect(await countSessionRows("appointments", resetTarget.demoSessionId)).toBe(0);

    await resetSessionSeedData(client, resetTarget.demoSessionId);
    expect(await countSessionRows("appointments", resetTarget.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.appointments,
    );
    expect(await countSessionRows("appointments", keep.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.appointments,
    );
  });

  it("rejects overlapping active appointments for the same technician", async () => {
    const session = await createIsolatedDemoSession();
    createdSessionIds.push(session.demoSessionId);
    const client = requireServiceSupabase();

    const { data: appt } = await client
      .from("appointments")
      .select("*")
      .eq("demo_session_id", session.demoSessionId)
      .limit(1)
      .single();
    expect(appt).toBeTruthy();

    const { error } = await client.from("appointments").insert({
      demo_session_id: session.demoSessionId,
      customer_id: appt!.customer_id,
      technician_id: appt!.technician_id,
      service_id: appt!.service_id,
      status: "scheduled",
      scheduled_start: appt!.scheduled_start,
      scheduled_end: appt!.scheduled_end,
      quoted_price_cents: appt!.quoted_price_cents,
      address_json: appt!.address_json,
      idempotency_key: `overlap-test-${randomBytes(8).toString("hex")}`,
    });

    expect(error).not.toBeNull();
  });

  it("rejects cross-session booking validation", async () => {
    const a = await createIsolatedDemoSession();
    const b = await createIsolatedDemoSession();
    createdSessionIds.push(a.demoSessionId, b.demoSessionId);

    const client = requireServiceSupabase();
    const { data: customerB } = await client
      .from("customers")
      .select("id")
      .eq("demo_session_id", b.demoSessionId)
      .limit(1)
      .single();
    const { data: serviceA } = await client
      .from("services")
      .select("id, base_price_cents, duration_minutes")
      .eq("demo_session_id", a.demoSessionId)
      .eq("code", "AC_DIAG")
      .single();
    const { data: techA } = await client
      .from("technicians")
      .select("id")
      .eq("demo_session_id", a.demoSessionId)
      .limit(1)
      .single();

    const start = new Date();
    start.setUTCDate(start.getUTCDate() + 90);
    start.setUTCHours(16, 0, 0, 0);
    const end = new Date(start.getTime() + (serviceA!.duration_minutes as number) * 60_000);

    const result = await validateBooking(toolContext(a.demoSessionId), {
      customerId: customerB!.id,
      serviceId: serviceA!.id,
      technicianId: techA!.id,
      slotStart: start.toISOString(),
      slotEnd: end.toISOString(),
      quotedPriceCents: serviceA!.base_price_cents as number,
      address: {
        line1: "1 Demo",
        city: "Dallas",
        state: "TX",
        postalCode: "75201",
      },
      customerConfirmed: true,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.valid).toBe(false);
      expect(result.data.errors.some((e) => e.code === "CUSTOMER_SCOPE")).toBe(true);
    }
  });

  it("enforces booking idempotency keys", async () => {
    const session = await createIsolatedDemoSession();
    createdSessionIds.push(session.demoSessionId);
    const client = requireServiceSupabase();
    const ctx = toolContext(session.demoSessionId);

    const { data: customer } = await client
      .from("customers")
      .select("id")
      .eq("demo_session_id", session.demoSessionId)
      .limit(1)
      .single();
    const { data: service } = await client
      .from("services")
      .select("id, base_price_cents, duration_minutes")
      .eq("demo_session_id", session.demoSessionId)
      .eq("code", "AC_DIAG")
      .single();
    const { data: tech } = await client
      .from("technicians")
      .select("id")
      .eq("demo_session_id", session.demoSessionId)
      .eq("employee_code", "TCH-01")
      .single();

    const { data: refAppt } = await client
      .from("appointments")
      .select("scheduled_start, scheduled_end")
      .eq("demo_session_id", session.demoSessionId)
      .eq("technician_id", tech!.id)
      .limit(1)
      .single();
    const start = new Date(refAppt!.scheduled_start as string);
    start.setUTCDate(start.getUTCDate() + 75);
    const end = new Date(refAppt!.scheduled_end as string);
    end.setUTCDate(end.getUTCDate() + 75);

    const payload = {
      customerId: customer!.id,
      serviceId: service!.id,
      technicianId: tech!.id,
      slotStart: start.toISOString(),
      slotEnd: end.toISOString(),
      quotedPriceCents: service!.base_price_cents as number,
      address: {
        line1: "500 Idempotent Way",
        city: "Dallas",
        state: "TX",
        postalCode: "75201",
      },
      customerConfirmed: true,
      idempotencyKey: `idem-${session.demoSessionId.slice(0, 8)}-${randomBytes(6).toString("hex")}`,
    };

    const first = await createBooking(ctx, payload);
    const second = await createBooking(ctx, payload);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.data.id).toBe(second.data.id);
    }
    expect(await countSessionRows("appointments", session.demoSessionId)).toBe(
      TEXAS_COMFORT_SEED_EXPECTATIONS.appointments + 1,
    );
  });

  it("denies anon role direct reads when anon key is configured", async () => {
    const url = process.env.SUPABASE_URL;
    const anon = process.env.SUPABASE_ANON_KEY;
    if (!url || !anon) {
      return;
    }
    const anonClient = createClient(url, anon, { auth: { persistSession: false } });
    const { data, error } = await anonClient.from("demo_sessions").select("id").limit(1);
    if (error) {
      expect(error.message.toLowerCase()).toMatch(/permission denied|row-level security|jwt/);
      return;
    }
    expect(data ?? []).toHaveLength(0);
  });
});