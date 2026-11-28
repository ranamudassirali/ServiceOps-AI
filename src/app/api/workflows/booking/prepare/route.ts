import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";
import {
  runBookingPreparationWorkflow,
  startBookingInputSchema,
} from "@/lib/workflows/booking-preparation";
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

  const parsed = startBookingInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", message: parsed.error.message }, { status: 400 });
  }

  const client = requireServiceSupabase();

  try {
    const result = await runBookingPreparationWorkflow(client, scope, parsed.data);
    return NextResponse.json({
      runId: result.runId,
      status: result.status,
      executionMode: result.state.executionMode,
      customerFacingResponse: result.state.customerFacingResponse,
      clarificationQuestion: result.state.clarificationQuestion,
      proposal: result.state.proposal,
      supervisor: result.state.supervisor,
      escalated: result.state.status === "escalated",
      simulated: result.state.executionMode === "mock",
    });
  } catch (err) {
    if (err instanceof AgentParseError) {
      const diagnostics = {
        agent: err.diagnostics.agent,
        model: err.diagnostics.model,
        executionMode: err.diagnostics.executionMode,
        responseLength: err.diagnostics.responseLength,
        finishReason: err.diagnostics.finishReason,
        parsingStage: err.diagnostics.parsingStage,
        category: err.diagnostics.category,
        workflowRunId: err.diagnostics.workflowRunId,
        tokenUsage: err.diagnostics.tokenUsage,
      };
      return NextResponse.json(
        {
          error: "AGENT_PARSE_FAILED",
          message: err.userMessage,
          category: err.diagnostics.category,
          diagnostics,
        },
        { status: 422 },
      );
    }
    const message = err instanceof Error ? err.message : "Workflow failed";
    if (message === "ACTIVE_WORKFLOW_EXISTS") {
      return NextResponse.json({ error: "ACTIVE_WORKFLOW_EXISTS", message }, { status: 409 });
    }
    return NextResponse.json({ error: "WORKFLOW_FAILED", message }, { status: 500 });
  }
}