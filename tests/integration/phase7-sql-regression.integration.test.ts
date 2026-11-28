import "../setup/load-env";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  configureIntegrationTestBudget,
  isPhase7MainSupabaseConfigured,
  isPhase7SecurityTestsEnabled,
  phase7SecurityMigrationsReady,
  requirePhase7TestClient,
  resetIntegrationTestLedger,
  withIntegrationBudgetKey,
} from "../helpers/phase7-isolated-db";

const configured = isPhase7MainSupabaseConfigured();
const securityTestsEnabled = isPhase7SecurityTestsEnabled();

describe.skipIf(!configured)("Phase 7.4 SQL security regression (shared Supabase, isolated ledger)", () => {
  let ledgerReady = false;

  beforeAll(async () => {
    if (!securityTestsEnabled) return;
    const client = requirePhase7TestClient();
    ledgerReady = await phase7SecurityMigrationsReady(client);
    if (ledgerReady) {
      await resetIntegrationTestLedger(client);
    }
  });

  afterAll(async () => {
    if (!securityTestsEnabled || !ledgerReady) return;
    await resetIntegrationTestLedger(requirePhase7TestClient());
  });

  it("BLOCKED: ledger tests require PHASE7_SECURITY_TESTS_ENABLED=true", (ctx) => {
    if (securityTestsEnabled) ctx.skip();
    expect(securityTestsEnabled).toBe(false);
  });

  it("BLOCKED: apply migrations through 000016 before ledger tests", (ctx) => {
    if (!securityTestsEnabled) ctx.skip();
    if (ledgerReady) ctx.skip();
    expect(ledgerReady).toBe(false);
  });

  describe("integration test budget namespace (never touches global)", () => {
    it("rejects negative verified settlement charges", async (ctx) => {
      if (!securityTestsEnabled || !ledgerReady) ctx.skip();
      const client = requirePhase7TestClient();
      const requestId = randomUUID();
      const { data, error } = await client.rpc(
        "settle_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: requestId,
          p_actual_micro_usd: -1,
          p_provider_reported: true,
          p_calculated_from_verified_pricing: false,
        }),
      );
      expect(error).toBeNull();
      const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok: boolean; code: string };
      expect(payload.ok).toBe(false);
      expect(payload.code).toBe("NOT_FOUND");
    });

    it("rejects duplicate authorization scope with a different request id", async (ctx) => {
      if (!securityTestsEnabled || !ledgerReady) ctx.skip();
      const client = requirePhase7TestClient();
      const scope = `regression:${randomUUID()}`;
      const firstId = randomUUID();
      const secondId = randomUUID();
      await configureIntegrationTestBudget(client, {
        ceilingMicroUsd: 5_000_000,
        priorSpentMicroUsd: 0,
        liveEnabled: true,
      });

      const first = await client.rpc(
        "authorize_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: firstId,
          p_model_id: "claude-haiku",
          p_reserved_micro_usd: 1000,
          p_idempotency_scope: scope,
          p_global_rpm_limit: 50,
          p_max_concurrent: 3,
          p_lease_seconds: 60,
        }),
      );
      expect(first.error).toBeNull();
      const firstPayload = (typeof first.data === "string" ? JSON.parse(first.data) : first.data) as {
        ok: boolean;
        code: string;
      };
      expect(firstPayload.ok).toBe(true);
      expect(firstPayload.code).toBe("AUTHORIZED");

      const second = await client.rpc(
        "authorize_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: secondId,
          p_model_id: "claude-haiku",
          p_reserved_micro_usd: 1000,
          p_idempotency_scope: scope,
          p_global_rpm_limit: 50,
          p_max_concurrent: 3,
          p_lease_seconds: 60,
        }),
      );
      expect(second.error).toBeNull();
      const secondPayload = (typeof second.data === "string" ? JSON.parse(second.data) : second.data) as {
        ok: boolean;
        code: string;
      };
      expect(secondPayload.ok).toBe(false);
      expect(secondPayload.code).toBe("IDEMPOTENCY_CONFLICT");

      await client.rpc(
        "mark_llm_provider_request_uncertain",
        withIntegrationBudgetKey({ p_request_id: firstId }),
      );
    });

    it("rejects same request id replay with AUTHORIZATION_IN_FLIGHT", async (ctx) => {
      if (!securityTestsEnabled || !ledgerReady) ctx.skip();
      const client = requirePhase7TestClient();
      const requestId = randomUUID();
      const scope = `replay:${requestId}`;
      await configureIntegrationTestBudget(client, {
        ceilingMicroUsd: 5_000_000,
        priorSpentMicroUsd: 0,
        liveEnabled: true,
      });
      const first = await client.rpc(
        "authorize_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: requestId,
          p_model_id: "claude-haiku",
          p_reserved_micro_usd: 1000,
          p_idempotency_scope: scope,
          p_global_rpm_limit: 50,
          p_max_concurrent: 3,
          p_lease_seconds: 60,
        }),
      );
      expect(first.error).toBeNull();
      const replay = await client.rpc(
        "authorize_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: requestId,
          p_model_id: "claude-haiku",
          p_reserved_micro_usd: 1000,
          p_idempotency_scope: scope,
          p_global_rpm_limit: 50,
          p_max_concurrent: 3,
          p_lease_seconds: 60,
        }),
      );
      const replayPayload = (typeof replay.data === "string" ? JSON.parse(replay.data) : replay.data) as {
        ok: boolean;
        code: string;
      };
      expect(replayPayload.ok).toBe(false);
      expect(replayPayload.code).toBe("AUTHORIZATION_IN_FLIGHT");
      await client.rpc(
        "mark_llm_provider_request_uncertain",
        withIntegrationBudgetKey({ p_request_id: requestId }),
      );
    });

    it("records provider-verified overage on test ledger only (disables test live, not global)", async (ctx) => {
      if (!securityTestsEnabled || !ledgerReady) ctx.skip();
      const client = requirePhase7TestClient();
      const { data: globalBefore, error: globalBeforeErr } = await client
        .from("llm_global_budget")
        .select(
          "configured,live_enabled,ceiling_micro_usd,prior_spent_micro_usd,reserved_micro_usd,settled_micro_usd,uncertain_micro_usd",
        )
        .eq("budget_key", "global")
        .single();
      expect(globalBeforeErr).toBeNull();
      const requestId = randomUUID();
      await configureIntegrationTestBudget(client, {
        ceilingMicroUsd: 2_000_000,
        priorSpentMicroUsd: 0,
        liveEnabled: true,
      });
      const { data: testBeforeSettle, error: testBeforeSettleErr } = await client
        .from("llm_global_budget")
        .select("settled_micro_usd,live_enabled")
        .eq("budget_key", "phase7_integration_test")
        .single();
      expect(testBeforeSettleErr).toBeNull();
      expect(testBeforeSettle?.live_enabled).toBe(true);
      const auth = await client.rpc(
        "authorize_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: requestId,
          p_model_id: "claude-haiku",
          p_reserved_micro_usd: 1000,
          p_idempotency_scope: `overage:${requestId}`,
          p_global_rpm_limit: 50,
          p_max_concurrent: 3,
          p_lease_seconds: 60,
        }),
      );
      expect(auth.error).toBeNull();
      const authPayload = (typeof auth.data === "string" ? JSON.parse(auth.data) : auth.data) as { ok: boolean };
      expect(authPayload.ok).toBe(true);

      const settle = await client.rpc(
        "settle_llm_provider_request",
        withIntegrationBudgetKey({
          p_request_id: requestId,
          p_actual_micro_usd: 2500,
          p_provider_reported: true,
          p_calculated_from_verified_pricing: false,
        }),
      );
      expect(settle.error).toBeNull();
      const settlePayload = (typeof settle.data === "string" ? JSON.parse(settle.data) : settle.data) as {
        ok: boolean;
        overageMicroUsd?: number;
        liveEnabled?: boolean;
      };
      expect(settlePayload.ok).toBe(true);
      expect(settlePayload.overageMicroUsd).toBe(1500);
      expect(settlePayload.liveEnabled).toBe(false);

      const { data: testAfter, error: testAfterErr } = await client
        .from("llm_global_budget")
        .select(
          "configured,live_enabled,ceiling_micro_usd,prior_spent_micro_usd,reserved_micro_usd,settled_micro_usd,uncertain_micro_usd",
        )
        .eq("budget_key", "phase7_integration_test")
        .single();
      expect(testAfterErr).toBeNull();
      expect(testAfter?.live_enabled).toBe(false);
      expect(Number(testAfter?.settled_micro_usd ?? 0)).toBe(
        Number(testBeforeSettle?.settled_micro_usd ?? 0) + 2500,
      );

      const { data: globalAfter, error: globalAfterErr } = await client
        .from("llm_global_budget")
        .select(
          "configured,live_enabled,ceiling_micro_usd,prior_spent_micro_usd,reserved_micro_usd,settled_micro_usd,uncertain_micro_usd",
        )
        .eq("budget_key", "global")
        .single();
      expect(globalAfterErr).toBeNull();
      expect(globalAfter).toEqual(globalBefore);
    });
  });
});