"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { parseJsonResponse } from "@/lib/http/parse-json-response";

type Timeline = {
  workflowType?: string;
  runId: string;
  status: string;
  steps: Array<{
    agent_name: string;
    phase: string;
    summary: string;
    output_json: Record<string, unknown> | null;
    step_order: number;
    created_at: string;
  }>;
  toolExecutions: Array<{
    tool_name: string;
    success: boolean;
    operation_type: string;
    result_json: Record<string, unknown> | null;
    created_at: string;
  }>;
};

type WorkflowStatusPayload = {
  workflowType: "booking" | "recovery";
  runId: string;
  status: string;
  startedAt?: string;
  stage?: string;
  executionMode?: string;
  simulated?: boolean;
  impact?: {
    affectedCount: number;
    scheduledValueAtRiskCents: number;
    scheduledValuePreservedCents?: number;
    scheduledValueStillAtRiskCents?: number;
  };
  recommendation?: {
    recommendedStrategyId?: string;
    rationale?: string;
    strategiesConverged?: boolean;
    unresolvedRisks?: string[];
    metricsUsed?: Record<string, number>;
  };
  strategiesConvergedAuthoritative?: boolean;
  supervisor?: { decision: string; summary: string; findings?: Array<{ code: string; message: string }> };
  supervisorLlm?: { decision: string; summary: string };
  execution?: {
    applied?: boolean;
    appliedCount?: number;
    unresolvedCount?: number;
    notificationCount?: number;
  };
  strategies?: Array<{ strategyId: string; metrics: Record<string, number> }>;
};

function agentStepMode(output: Record<string, unknown> | null): string {
  if (!output) return "n/a";
  if (typeof output.executionMode === "string") return output.executionMode;
  if (output.simulated === true) return "mock";
  if (output.simulated === false) return "live";
  return "n/a";
}

function agentStepModel(output: Record<string, unknown> | null): string {
  if (!output || output.model == null || output.model === "") return "not recorded";
  return String(output.model);
}

function readRunIdFromLocation(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("runId") ?? "";
}

export function MissionControlClient() {
  const [runId, setRunId] = useState(readRunIdFromLocation);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [statusPayload, setStatusPayload] = useState<WorkflowStatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);

  const load = useCallback(async () => {
    const id = runId.trim();
    if (!id) return;
    try {
      const [statusRes, timelineRes] = await Promise.all([
        fetch(`/api/workflows/${id}`),
        fetch(`/api/workflows/${id}/timeline`),
      ]);
      const statusParsed = await parseJsonResponse<WorkflowStatusPayload & { message?: string; error?: string }>(
        statusRes,
      );
      const timelineParsed = await parseJsonResponse<Timeline & { message?: string; error?: string }>(timelineRes);

      if (!statusParsed.ok) {
        throw new Error(statusParsed.error);
      }
      if (!timelineParsed.ok) {
        throw new Error(timelineParsed.error);
      }
      if (!statusRes.ok) {
        throw new Error(statusParsed.data.message ?? statusParsed.data.error ?? "Failed to load status");
      }
      if (!timelineRes.ok) {
        throw new Error(timelineParsed.data.message ?? timelineParsed.data.error ?? "Failed to load timeline");
      }

      setStatusPayload(statusParsed.data);
      setTimeline(timelineParsed.data);
      setError(null);
    } catch (e) {
      setTimeline(null);
      setStatusPayload(null);
      setError(e instanceof Error ? e.message : "Load failed");
    }
  }, [runId]);

  useEffect(() => {
    if (!polling || !runId) return;
    const intervalId = setInterval(load, 3000);
    return () => clearInterval(intervalId);
  }, [polling, runId, load]);

  const formatUsd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-64 flex-1 rounded-md border px-3 py-2 text-sm"
          placeholder="Paste workflow run ID from Service Desk or Recovery Center"
          value={runId}
          onChange={(e) => setRunId(e.target.value)}
        />
        <Button type="button" variant="outline" onClick={load}>
          Load
        </Button>
        <Button type="button" variant={polling ? "default" : "secondary"} onClick={() => setPolling((v) => !v)}>
          {polling ? "Polling on" : "Poll every 3s"}
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {statusPayload && (
        <div className="space-y-3 rounded-md border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Workflow</span>
            <Badge>{statusPayload.status}</Badge>
            <Badge variant="outline">{statusPayload.workflowType}</Badge>
            {statusPayload.executionMode && (
              <Badge variant="secondary">LLM: {statusPayload.executionMode}</Badge>
            )}
          </div>

          {statusPayload.workflowType === "recovery" && (
            <div className="space-y-2 text-sm">
              {statusPayload.impact && (
                <p>
                  Affected <strong>{statusPayload.impact.affectedCount}</strong> · at risk{" "}
                  {formatUsd(statusPayload.impact.scheduledValueAtRiskCents)}
                  {statusPayload.execution?.applied ? (
                    <>
                      {" "}
                      · applied {statusPayload.execution.appliedCount ?? 0} · unresolved{" "}
                      {statusPayload.execution.unresolvedCount ?? 0}
                    </>
                  ) : null}
                </p>
              )}
              {statusPayload.recommendation?.rationale && (
                <p>
                  <span className="font-medium">Planner rationale: </span>
                  {statusPayload.recommendation.rationale}
                </p>
              )}
              {statusPayload.strategiesConvergedAuthoritative && (
                <p className="text-xs text-amber-700">
                  Authoritative (deterministic): all three strategies produced the same assignment set. LLM tradeoff text
                  may still mention divergence.
                </p>
              )}
              {statusPayload.supervisor && (
                <p>
                  Supervisor (deterministic): <strong>{statusPayload.supervisor.decision}</strong> —{" "}
                  {statusPayload.supervisor.summary}
                </p>
              )}
              {statusPayload.supervisorLlm && (
                <p>
                  Supervisor (LLM narrative): {statusPayload.supervisorLlm.decision} — {statusPayload.supervisorLlm.summary}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {timeline && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Agent steps</h2>
            <ul className="space-y-2">
              {timeline.steps.length === 0 && (
                <li className="text-sm text-muted-foreground">No agent steps persisted for this run.</li>
              )}
              {timeline.steps.map((step) => (
                <li key={`${step.step_order}-${step.agent_name}`} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{step.agent_name}</span>
                    <span className="text-xs text-muted-foreground">{step.phase}</span>
                  </div>
                  <p className="mt-1">{step.summary}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Model: {agentStepModel(step.output_json)} · Mode: {agentStepMode(step.output_json)}
                    {typeof step.output_json?.correctiveRetriesAttempted === "number"
                      ? ` · Retries: ${step.output_json.correctiveRetriesAttempted}`
                      : ""}
                  </p>
                  {step.agent_name === "recovery_planner" &&
                    statusPayload?.strategiesConvergedAuthoritative &&
                    Array.isArray(step.output_json?.unresolvedRisks) &&
                    (step.output_json.unresolvedRisks as string[]).some((r) => /converg/i.test(r)) && (
                      <p className="mt-1 text-xs text-amber-700">
                        LLM noted non-convergence; deterministic engine recorded convergence (see summary above).
                      </p>
                    )}
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Tool executions</h2>
            <ul className="space-y-2">
              {timeline.toolExecutions.length === 0 && (
                <li className="text-sm text-muted-foreground">No tool executions logged.</li>
              )}
              {timeline.toolExecutions.map((tool) => (
                <li key={`${tool.tool_name}-${tool.created_at}`} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <code>{tool.tool_name}</code>
                    <Badge variant={tool.success ? "outline" : "destructive"}>
                      {tool.success ? "success" : "failed"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {tool.operation_type} ·{" "}
                    {typeof tool.result_json?.durationMs === "number"
                      ? `${tool.result_json.durationMs}ms`
                      : "duration n/a"}
                    {tool.result_json?.invokedBy ? ` · ${String(tool.result_json.invokedBy)}` : ""}
                    {tool.result_json?.phase ? ` (${String(tool.result_json.phase)})` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}