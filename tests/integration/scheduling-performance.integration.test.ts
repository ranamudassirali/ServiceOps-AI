import "../setup/load-env";
import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";
import { getAvailableSlots, getEligibleTechnicians } from "@/lib/tools/scheduling";
import type { ToolContext } from "@/lib/tools/context";

const configured = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);

async function createSession(): Promise<string> {
  const client = requireServiceSupabase();
  const token = randomBytes(16).toString("hex");
  const { data, error } = await client
    .from("demo_sessions")
    .insert({ session_token: token, label: "perf-test" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "session");
  await seedTexasComfortHvac(client, data.id);
  return data.id;
}

const sessionIds: string[] = [];

describe.skipIf(!configured)("Scheduling performance (batched reads)", () => {
  afterAll(async () => {
    const client = requireServiceSupabase();
    for (const id of sessionIds) {
      await client.from("demo_sessions").delete().eq("id", id);
    }
  });

  it(
    "measures getAvailableSlots and getEligibleTechnicians duration",
    async () => {
      const demoSessionId = await createSession();
      sessionIds.push(demoSessionId);
      const client = requireServiceSupabase();
      const ctx: ToolContext = { client, demoSessionId, sessionToken: "perf-test-token" };

      const { data: service } = await client
        .from("services")
        .select("id, duration_minutes")
        .eq("demo_session_id", demoSessionId)
        .eq("code", "AC_DIAG")
        .single();

      const from = new Date("2026-12-01T13:00:00.000Z");
      const to = new Date("2026-12-08T13:00:00.000Z");
      const address = { line1: "100 Main St", city: "Dallas", state: "TX", postalCode: "75201" };

      const slotStart = "2026-12-04T13:00:00.000Z";
      const slotEnd = new Date(new Date(slotStart).getTime() + (service!.duration_minutes as number) * 60_000).toISOString();

      const t0 = Date.now();
      const elig = await getEligibleTechnicians(ctx, {
        serviceId: service!.id as string,
        slotStart,
        slotEnd,
      });
      const eligibleMs = Date.now() - t0;

      const s0 = Date.now();
      const slots = await getAvailableSlots(ctx, {
        serviceId: service!.id as string,
        fromDate: from.toISOString(),
        toDate: to.toISOString(),
        address,
      });
      const slotsMs = Date.now() - s0;

      expect(elig.ok).toBe(true);
      expect(slots.ok).toBe(true);

      // eslint-disable-next-line no-console
      console.info(
        JSON.stringify({
          benchmark: "scheduling-performance",
          getEligibleTechniciansMs: eligibleMs,
          getAvailableSlotsMs: slotsMs,
          slotCount: slots.ok ? slots.data.slots.length : 0,
        }),
      );

      expect(slotsMs).toBeLessThan(15_000);
      expect(eligibleMs).toBeLessThan(5_000);
    },
    60_000,
  );
});