import { NextResponse } from "next/server";
import { z } from "zod";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";

const querySchema = z.object({
  workflowRunId: z.string().uuid().optional(),
  recoveryPlanId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    workflowRunId: url.searchParams.get("workflowRunId") ?? undefined,
    recoveryPlanId: url.searchParams.get("recoveryPlanId") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }
  const client = requireServiceSupabase();

  if (parsed.data.workflowRunId) {
    const { data: run } = await client
      .from("workflow_runs")
      .select("state_json, status")
      .eq("id", parsed.data.workflowRunId)
      .eq("demo_session_id", scope.demoSessionId)
      .single();
    if (!run) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    const state = run.state_json as {
      impact?: Record<string, unknown>;
      strategies?: Array<{ strategyId: string; metrics: Record<string, unknown> }>;
      recommendation?: Record<string, unknown>;
      execution?: Record<string, unknown>;
      status?: string;
    };
    const proposed = state.strategies?.find((s) => s.strategyId === state.recommendation?.recommendedStrategyId);
    return NextResponse.json({
      mode: run.status === "completed" && state.execution?.applied ? "applied" : "proposed",
      workflowStatus: run.status,
      impact: state.impact,
      proposedMetrics: proposed?.metrics ?? state.strategies?.[0]?.metrics,
      appliedMetrics: state.execution?.applied ? proposed?.metrics : undefined,
      recommendation: state.recommendation,
      execution: state.execution,
    });
  }

  if (parsed.data.recoveryPlanId) {
    const { data: plan } = await client
      .from("recovery_plans")
      .select("impact_json, status, strategy_id")
      .eq("id", parsed.data.recoveryPlanId)
      .eq("demo_session_id", scope.demoSessionId)
      .single();
    if (!plan) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    return NextResponse.json({
      mode: plan.status === "applied" || plan.status === "partial" ? "applied" : "proposed",
      proposedMetrics: plan.impact_json,
      strategyId: plan.strategy_id,
      planStatus: plan.status,
    });
  }

  return NextResponse.json({ error: "INVALID_INPUT", message: "Provide workflowRunId or recoveryPlanId" }, { status: 400 });
}