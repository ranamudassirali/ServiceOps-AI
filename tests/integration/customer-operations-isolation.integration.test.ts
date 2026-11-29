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
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";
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
    .insert({ session_token: sessionToken, label: "portal-ops-isolation" })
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

describe.skipIf(!configured || !mockLlm)(
  "Customer portal vs Operations Console isolation (same demo session)",
  () => {
    afterAll(async () => {
      for (const id of createdSessionIds) {
        await deleteDemoSession(id);
      }
    });

    it("operations booking uses request customer even when portal cookie would differ", async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const client = requireServiceSupabase();
      const customer1 = await loadCustomerByEmail(
        scope.demoSessionId,
        "customer1@demo-texascomfort.example",
      );
      const customer2 = await loadCustomerByEmail(
        scope.demoSessionId,
        "customer2@demo-texascomfort.example",
      );

      const portalPrep = await runBookingPreparationWorkflow(
        client,
        scope,
        {
          customerRequest: augmentCustomerRequestWithDemoProfile(
            customer1,
            "AC not cooling — diagnostic next week morning",
          ),
        },
        { portalCustomerId: customer1.id, bookingChannel: "customer_portal" },
      );
      expect(portalPrep.state.proposal?.customerId).toBe(customer1.id);

      await runBookingConfirmation(client, scope, portalPrep.runId, {
        customerConfirmed: false,
        idempotencyKey: "iso-decline-portal-12345678",
        decline: true,
      });

      const opsRequest =
        DEMO_EXAMPLE_REQUESTS.find((r) => r.id === "ac_booking")?.text.replace(
          "customer1@demo-texascomfort.example",
          "customer2@demo-texascomfort.example",
        ) ??
        `Hi, I'm customer2@demo-texascomfort.example at 102 Main Street, Dallas TX 75201. My AC is not cooling upstairs. Can I get a diagnostic visit next week in the morning?`;

      const opsPrep = await runBookingPreparationWorkflow(client, scope, { customerRequest: opsRequest }, {
        bookingChannel: "operations",
      });

      expect(opsPrep.state.bookingChannel).toBe("operations");
      expect(opsPrep.state.portalCustomerId).toBeUndefined();
      expect(opsPrep.state.proposal?.customerId).toBe(customer2.id);
      expect(opsPrep.state.supervisor?.decision).toBeDefined();

      expect(() => assertCustomerPortalWorkflowAccess(opsPrep.state, customer1.id)).toThrow(
        CustomerPortalAccessError,
      );
      expect(() => assertCustomerPortalWorkflowAccess(opsPrep.state, customer2.id)).toThrow(
        CustomerPortalAccessError,
      );

      await runBookingConfirmation(client, scope, opsPrep.runId, {
        customerConfirmed: false,
        idempotencyKey: "iso-decline-ops-12345678",
        decline: true,
      });
    });

    it("portal workflows reject other demo customer identities", async () => {
      const scope = await createIsolatedDemoSession();
      createdSessionIds.push(scope.demoSessionId);
      const client = requireServiceSupabase();
      const customer1 = await loadCustomerByEmail(
        scope.demoSessionId,
        "customer1@demo-texascomfort.example",
      );
      const customer2 = await loadCustomerByEmail(
        scope.demoSessionId,
        "customer2@demo-texascomfort.example",
      );

      const portalPrep = await runBookingPreparationWorkflow(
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

      expect(() => assertCustomerPortalWorkflowAccess(portalPrep.state, customer2.id)).toThrow(
        CustomerPortalAccessError,
      );
      assertCustomerPortalWorkflowAccess(portalPrep.state, customer1.id);

      await runBookingConfirmation(client, scope, portalPrep.runId, {
        customerConfirmed: false,
        idempotencyKey: "iso-decline-portal2-12345678",
        decline: true,
      });
    });
  },
);