import type { DatabaseClient } from "@/lib/db/client";
import type { RecoveryPlanPayload } from "@/lib/tools/logic/recovery";
import type { StrategyMetrics } from "@/lib/tools/logic/recovery-strategies";
import type { RecoverySupervisorResult } from "@/lib/workflows/recovery-supervisor-validate";

const SCHEMA_EXTENDED_PATTERN = /plan_version|strategy_id|validation_json|supervisor_json|schema cache/i;

export async function insertRecoveryPlanRow(
  client: DatabaseClient,
  params: {
    demoSessionId: string;
    disruptionId: string;
    workflowRunId: string;
    strategyId: string;
    planVersion: number;
    status: string;
    planJson: RecoveryPlanPayload;
    impactJson: StrategyMetrics;
    validation: RecoverySupervisorResult;
  },
): Promise<string> {
  const extended = {
    demo_session_id: params.demoSessionId,
    disruption_id: params.disruptionId,
    workflow_run_id: params.workflowRunId,
    strategy_id: params.strategyId,
    plan_version: params.planVersion,
    status: params.status,
    plan_json: params.planJson,
    impact_json: params.impactJson,
    validation_json: params.validation,
    supervisor_json: params.validation,
  };

  const { data, error } = await client.from("recovery_plans").insert(extended).select("id").single();
  if (!error && data) return data.id as string;

  if (error && SCHEMA_EXTENDED_PATTERN.test(error.message)) {
    const { data: legacy, error: legacyErr } = await client
      .from("recovery_plans")
      .insert({
        demo_session_id: params.demoSessionId,
        disruption_id: params.disruptionId,
        status: params.status,
        plan_json: {
          ...params.planJson,
          workflowRunId: params.workflowRunId,
          validation: params.validation,
        },
        impact_json: { ...params.impactJson, strategyId: params.strategyId },
      })
      .select("id")
      .single();
    if (legacyErr || !legacy) {
      throw new Error(
        `Recovery plan insert failed (apply migration 20251128100006 for full schema): ${legacyErr?.message ?? error.message}`,
      );
    }
    return legacy.id as string;
  }

  throw new Error(error?.message ?? "Recovery plan insert failed");
}

export async function readPlanVersion(
  client: DatabaseClient,
  planId: string,
): Promise<number> {
  const { data, error } = await client
    .from("recovery_plans")
    .select("plan_version, plan_json")
    .eq("id", planId)
    .single();
  if (error) throw new Error(error.message);
  if (data?.plan_version != null) return data.plan_version as number;
  const json = data?.plan_json as RecoveryPlanPayload | undefined;
  return json?.planVersion ?? 1;
}