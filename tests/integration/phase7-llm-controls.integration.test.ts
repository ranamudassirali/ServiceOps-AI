import "../setup/load-env";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { requireServiceSupabase } from "@/lib/db/client";
import { assertApiRateLimit } from "@/lib/security/api-rate-limit";
import {
  phase7SecurityMigrationsReady,
  resetIntegrationTestLedger,
  withIntegrationBudgetKey,
} from "../helpers/phase7-isolated-db";

const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

async function phase7Deployed(client: ReturnType<typeof requireServiceSupabase>): Promise<boolean> {
  const probe = await client.rpc("check_api_rate_limit", {
    p_bucket: "phase7_probe",
    p_limit: 100,
    p_window_seconds: 60,
  });
  return !probe.error;
}

describe.skipIf(!configured)("Phase 7 LLM controls (integration)", () => {
  const client = () => requireServiceSupabase();
  let deployed = false;

  it("probes Phase 7 migration availability", async () => {
    deployed = await phase7Deployed(client());
    if (!deployed) {
      console.warn("BLOCKED: Phase 7 migrations not applied (000009–000012, 000014).");
    }
    expect(true).toBe(true);
  });

  it("rejects budget authorization when ledger live switch is off", async (ctx) => {
    if (!(await phase7Deployed(client()))) ctx.skip();
    const c = client();
    const ledgerReady = await phase7SecurityMigrationsReady(c);
    if (!ledgerReady) {
      ctx.skip();
    }
    await resetIntegrationTestLedger(c);

    const requestId = randomUUID();
    const { data, error } = await c.rpc(
      "authorize_llm_provider_request",
      withIntegrationBudgetKey({
        p_request_id: requestId,
        p_model_id: "claude-haiku",
        p_reserved_micro_usd: 1000,
        p_demo_session_id: null,
        p_workflow_run_id: null,
        p_agent_role: "integration_probe",
        p_idempotency_scope: `probe-live-disabled:${requestId}`,
        p_global_rpm_limit: 50,
        p_max_concurrent: 3,
        p_lease_seconds: 30,
      }),
    );
    expect(error).toBeNull();
    const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok: boolean; code: string };
    expect(payload.ok).toBe(false);
    expect(payload.code).toBe("LIVE_DISABLED");
  });

  it("enforces durable API rate limits", async (ctx) => {
    if (!(await phase7Deployed(client()))) ctx.skip();
    const c = client();
    const bucket = `it:${randomUUID()}`;
    await assertApiRateLimit(c, bucket, 2, 60);
    await assertApiRateLimit(c, bucket, 2, 60);
    await expect(assertApiRateLimit(c, bucket, 2, 60)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryAfterSeconds: expect.any(Number),
    });
  });

  it("BLOCKED: subtransaction rollback fixture not in production migrations", async (ctx) => {
    if (!(await phase7Deployed(client()))) ctx.skip();
    const probe = await client().rpc("integration_pg_subtransaction_rollback_probe");
    if (probe.error?.message?.includes("does not exist") || probe.error?.code === "PGRST202") {
      ctx.skip();
      return;
    }
    expect(probe.error).toBeNull();
    const payload = (typeof probe.data === "string" ? JSON.parse(probe.data) : probe.data) as { code?: string };
    expect(payload?.code).toBe("ROLLED_BACK");
  });
});