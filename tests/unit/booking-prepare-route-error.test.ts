import { describe, expect, it } from "vitest";
import { mapBookingPrepareWorkflowError } from "@/lib/http/booking-prepare-route-error";
import { ProviderError } from "@/lib/llm/types";
import { LIVE_CONFIG_USER_MESSAGE } from "@/lib/llm/live-config-readiness";

describe("mapBookingPrepareWorkflowError", () => {
  it("maps LIVE_DISABLED ProviderError to HTTP 503 with safe message", async () => {
    const err = new ProviderError(
      "LIVE_DISABLED",
      "Live mode requires verified pricing env var LLM_PRICE_SONNET_INPUT_MICRO_USD_PER_M.",
    );
    const res = mapBookingPrepareWorkflowError(err);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; message: string; retryable?: boolean };
    expect(body.error).toBe("LIVE_DISABLED");
    expect(body.message).toBe(LIVE_CONFIG_USER_MESSAGE);
    expect(body.retryable).toBe(false);
    expect(body.message).not.toContain("LLM_PRICE_SONNET");
  });

  it("maps BUDGET_EXCEEDED to 402", async () => {
    const res = mapBookingPrepareWorkflowError(new ProviderError("BUDGET_EXCEEDED", "Budget exhausted"));
    expect(res.status).toBe(402);
  });

  it("maps AGENT_TOOL_LOOP_EXCEEDED to 422", async () => {
    const res = mapBookingPrepareWorkflowError(new Error("AGENT_TOOL_LOOP_EXCEEDED:intake"));
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: string; agent?: string };
    expect(body.error).toBe("AGENT_TOOL_LOOP_EXCEEDED");
    expect(body.agent).toBe("intake");
  });

  it("maps WORKFLOW_LLM_BUDGET_EXCEEDED to 402", async () => {
    const res = mapBookingPrepareWorkflowError(new Error("WORKFLOW_LLM_BUDGET_EXCEEDED"));
    expect(res.status).toBe(402);
    const body = (await res.json()) as { error: string; retryable?: boolean };
    expect(body.error).toBe("WORKFLOW_LLM_BUDGET_EXCEEDED");
    expect(body.retryable).toBe(true);
  });

  it("maps unknown errors to 500 WORKFLOW_FAILED", async () => {
    const res = mapBookingPrepareWorkflowError(new Error("unexpected"));
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("WORKFLOW_FAILED");
  });
});