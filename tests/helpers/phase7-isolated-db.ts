import type { DatabaseClient } from "@/lib/db/client";
import { requireServiceSupabase } from "@/lib/db/client";

/** Isolated ledger row in the same Supabase project — never the judging `global` budget. */
export const PHASE7_INTEGRATION_BUDGET_KEY = "phase7_integration_test" as const;

export function isPhase7MainSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Opt-in: destructive ledger tests on `phase7_integration_test` namespace only. */
export function isPhase7SecurityTestsEnabled(): boolean {
  return process.env.PHASE7_SECURITY_TESTS_ENABLED === "true";
}

export function requirePhase7TestClient(): DatabaseClient {
  if (!isPhase7MainSupabaseConfigured()) {
    throw new Error("BLOCKED: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required");
  }
  return requireServiceSupabase();
}

export async function phase7SecurityMigrationsReady(client: DatabaseClient): Promise<boolean> {
  const probe = await client.rpc("reset_llm_integration_test_ledger");
  if (probe.error?.code === "PGRST202") return false;
  const message = probe.error?.message ?? "";
  if (message.includes("Could not find the function")) return false;
  return true;
}

export async function resetIntegrationTestLedger(client: DatabaseClient): Promise<void> {
  const { data, error } = await client.rpc("reset_llm_integration_test_ledger");
  if (error) throw new Error(`reset_llm_integration_test_ledger failed: ${error.message}`);
  const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean };
  if (!payload?.ok) throw new Error("reset_llm_integration_test_ledger returned not ok");
}

export async function configureIntegrationTestBudget(
  client: DatabaseClient,
  params: { ceilingMicroUsd: number; priorSpentMicroUsd: number; liveEnabled: boolean },
): Promise<void> {
  const { data, error } = await client.rpc("configure_llm_integration_test_budget", {
    p_ceiling_micro_usd: params.ceilingMicroUsd,
    p_prior_spent_micro_usd: params.priorSpentMicroUsd,
    p_live_enabled: params.liveEnabled,
  });
  if (error) throw new Error(`configure_llm_integration_test_budget failed: ${error.message}`);
  const payload = (typeof data === "string" ? JSON.parse(data) : data) as { ok?: boolean; code?: string };
  if (!payload?.ok) {
    throw new Error(`configure_llm_integration_test_budget rejected: ${payload.code ?? "unknown"}`);
  }
}

export function withIntegrationBudgetKey<T extends Record<string, unknown>>(rpcArgs: T): T & {
  p_budget_key: typeof PHASE7_INTEGRATION_BUDGET_KEY;
} {
  return { ...rpcArgs, p_budget_key: PHASE7_INTEGRATION_BUDGET_KEY };
}

export async function phase7CoreMigrationsReady(client: DatabaseClient): Promise<boolean> {
  const probe = await client.rpc("persist_workflow_run_state", {
    p_demo_session_id: "00000000-0000-0000-0000-000000000000",
    p_workflow_run_id: "00000000-0000-0000-0000-000000000001",
    p_state_json: {},
    p_status: "running",
    p_persistence_mode: "unleased",
  });
  if (probe.error?.code === "PGRST202") return false;
  const message = probe.error?.message ?? "";
  if (message.includes("Could not find the function")) return false;
  return true;
}