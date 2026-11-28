import { NextResponse } from "next/server";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { readMutationJsonBody } from "@/lib/http/mutation-request";
import { withMutationRoute, assertApiRateLimit } from "@/lib/http/handle-mutation-route";
import { API_RATE_LIMITS } from "@/lib/security/api-rate-limit";
import {
  runRecoveryAnalysisWorkflow,
  startRecoveryAnalysisSchema,
} from "@/lib/workflows/recovery-orchestration";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";

export async function POST(request: Request) {
  return withMutationRoute(request, async ({ scope, client }) => {
    await assertApiRateLimit(
      client,
      `recovery_analyze:${scope.demoSessionId}`,
      API_RATE_LIMITS.recoveryAnalyzePerSession10m,
    );

    let body: unknown;
    try {
      body = await readMutationJsonBody(request);
    } catch (err) {
      return mapThrownError(err);
    }

    const parsed = startRecoveryAnalysisSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(400, "INVALID_INPUT", parsed.error.message);
    }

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
        return apiError(422, "AGENT_PARSE_FAILED", err.userMessage, { category: err.diagnostics.category });
      }
      const message = err instanceof Error ? err.message : "Recovery analysis failed";
      if (message === "DISRUPTION_ANALYSIS_IN_PROGRESS" || message.includes("WORKFLOW_BUSY")) {
        return apiError(409, "WORKFLOW_BUSY", message);
      }
      return apiError(500, "RECOVERY_FAILED", "Recovery analysis failed.");
    }
  });
}