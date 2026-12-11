import { NextResponse } from "next/server";
import { AgentParseError } from "@/lib/llm/parse-diagnostics";
import { LIVE_CONFIG_USER_MESSAGE } from "@/lib/llm/live-config-readiness";
import { ProviderError } from "@/lib/llm/types";
import { apiError, mapThrownError } from "@/lib/http/api-error";
import { SecurityControlError } from "@/lib/security/security-rpc";

/** Maps booking preparation workflow failures to safe HTTP responses (operations + customer portal). */
export function mapBookingPrepareWorkflowError(err: unknown): NextResponse {
  if (err instanceof AgentParseError) {
    return apiError(422, "AGENT_PARSE_FAILED", err.userMessage, {
      category: err.diagnostics.category,
      workflowRunId: err.diagnostics.workflowRunId,
    });
  }
  if (err instanceof SecurityControlError) {
    return mapThrownError(err);
  }
  if (err instanceof ProviderError) {
    if (err.code === "LIVE_DISABLED") {
      return apiError(503, "LIVE_DISABLED", LIVE_CONFIG_USER_MESSAGE, { retryable: false });
    }
    if (err.code === "RATE_LIMITED") {
      return apiError(429, err.code, err.message, { retryable: err.retryable });
    }
    if (err.code === "BUDGET_EXCEEDED") {
      return apiError(402, err.code, err.message, { retryable: false });
    }
    return apiError(502, err.code, err.message, { retryable: err.retryable });
  }

  const message = err instanceof Error ? err.message : "Workflow failed";
  if (message === "ACTIVE_WORKFLOW_EXISTS" || message.includes("WORKFLOW_BUSY")) {
    return apiError(409, "ACTIVE_WORKFLOW_EXISTS", message);
  }
  if (message === "WORKFLOW_LLM_BUDGET_EXCEEDED") {
    return apiError(
      402,
      "WORKFLOW_LLM_BUDGET_EXCEEDED",
      "This booking workflow reached its allowed number of AI steps. Start a new preparation run or shorten the request.",
      { retryable: true },
    );
  }
  if (message.startsWith("AGENT_TOOL_LOOP_EXCEEDED:")) {
    const role = message.split(":")[1] ?? "agent";
    return apiError(
      422,
      "AGENT_TOOL_LOOP_EXCEEDED",
      `The ${role} agent did not finish within the allowed steps. Please retry.`,
      { retryable: true, agent: role },
    );
  }
  if (message === "WORKFLOW_REPLAN_LIMIT_EXCEEDED") {
    return apiError(
      422,
      "WORKFLOW_REPLAN_LIMIT_EXCEEDED",
      "We could not produce an acceptable proposal within the allowed review attempts.",
      { retryable: true },
    );
  }
  return apiError(500, "WORKFLOW_FAILED", "Workflow preparation failed.");
}