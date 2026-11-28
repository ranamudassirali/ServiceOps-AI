import { NextResponse } from "next/server";

import { requireServiceSupabase } from "@/lib/db/client";
import type { RecoveryPlanPayload } from "@/lib/tools/logic/recovery";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";

type Params = { params: Promise<{ planId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { planId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }

  const client = requireServiceSupabase();
  const { data, error } = await client
    .from("recovery_plans")
    .select("id, strategy_id, plan_json, status")
    .eq("id", planId)
    .eq("demo_session_id", scope.demoSessionId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "DB_ERROR", message: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const plan = data.plan_json as RecoveryPlanPayload;
  return NextResponse.json({
    planId: data.id,
    strategyId: data.strategy_id,
    planStatus: data.status,
    assignments: plan.assignments ?? [],
    baseline: plan.baseline ?? {},
    metrics: plan.metrics ?? null,
  });
}