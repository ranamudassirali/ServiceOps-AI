import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import {
  runRecoveryAnalysisWorkflow,
  startRecoveryAnalysisSchema,
} from "@/lib/workflows/recovery-orchestration";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";

export async function POST(request: Request) {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", message: "Initialize a demo session first." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const parsed = startRecoveryAnalysisSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }
  const client = requireServiceSupabase();
  try {
    const result = await runRecoveryAnalysisWorkflow(client, scope, parsed.data);
    return NextResponse.json({
      runId: result.runId,
      status: result.status,
      state: result.state,
      simulated: result.state.executionMode === "mock",
    });
  } catch (err) {
    if (err instanceof AgentParseError) {
      return NextResponse.json(
        {
          error: "AGENT_PARSE_FAILED",
          message: err.userMessage,
          diagnostics: err.diagnostics,
        },
        { status: 422 },
      );
    }
    const message = err instanceof Error ? err.message : "Recovery analysis failed";
    return NextResponse.json({ error: "RECOVERY_FAILED", message }, { status: 500 });
  }
}