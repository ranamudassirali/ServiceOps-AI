import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { approveRecoveryPlan, approveRecoverySchema } from "@/lib/workflows/recovery-orchestration";

type Params = { params: Promise<{ runId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { runId } = await params;
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const parsed = approveRecoverySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }
  const client = requireServiceSupabase();
  const result = await approveRecoveryPlan(client, scope, runId, parsed.data);
  if (!result.ok) {
    const status =
      result.code === "RPC_NOT_DEPLOYED" ? 503 : result.code === "INVALID_STATE" ? 409 : 400;
    return NextResponse.json(result, { status });
  }
  return NextResponse.json(result);
}