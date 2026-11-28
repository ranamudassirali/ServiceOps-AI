import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import { rejectRecoveryPlan, rejectRecoverySchema } from "@/lib/workflows/recovery-orchestration";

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
    body = {};
  }
  const parsed = rejectRecoverySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }
  const client = requireServiceSupabase();
  try {
    await rejectRecoveryPlan(client, scope, runId, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reject failed";
    return NextResponse.json({ error: "REJECT_FAILED", message }, { status: 400 });
  }
}