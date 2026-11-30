"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Copy } from "lucide-react";
import { buildRecoveryImpactHref } from "@/features/impact/business-impact-loading";

import {
  buildPipelineEvents,
  ExecutionPipeline,
  ToolExecutionsTable,
} from "@/components/design-system/execution-pipeline";
import { EmptyState } from "@/components/design-system/empty-state";
import { ExecutionModeBadge } from "@/components/design-system/execution-mode-badge";
import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { StatusBadge, workflowStatusTone } from "@/components/design-system/status-badge";
import {
  BOOKING_WORKFLOW_MAP,
  RECOVERY_WORKFLOW_MAP,
  WorkflowTimeline,
} from "@/components/design-system/workflow-timeline";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseJsonResponse } from "@/lib/http/parse-json-response";
import {
  isTerminalWorkflowStatus,
  type WorkflowRunSummary,
} from "@/lib/mission-control/workflow-selection";
import { shortRunId } from "@/lib/overview/session-metrics";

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
  executionMode?: string;
  impact?: {
    affectedCount: number;
    scheduledValueAtRiskCents: number;
  };
  recommendation?: { rationale?: string };
  execution?: {
    applied?: boolean;
    appliedCount?: number;
    unresolvedCount?: number;
  };
};

function humanPipelineLabels(status: WorkflowStatusPayload | null): string[] {
  if (!status) return [];
  const labels: string[] = [];
  if (status.workflowType === "booking") {
    if (["awaiting_confirmation", "completed"].includes(status.status)) {
      labels.push("Customer confirmation gate");
    }
    if (status.status === "completed") labels.push("Transactional booking commit");
  }
  if (status.workflowType === "recovery") {
    if (["awaiting_approval", "completed"].includes(status.status)) labels.push("Manager approval gate");
    if (status.execution?.applied) labels.push("Transactional recovery apply");
  }
  return labels;
}

async function fetchRunPayload(id: string) {
  const [statusRes, timelineRes] = await Promise.all([
    fetch(`/api/workflows/${id}`),
    fetch(`/api/workflows/${id}/timeline`),
  ]);
  const statusParsed = await parseJsonResponse<WorkflowStatusPayload & { message?: string; error?: string }>(statusRes);
  const timelineParsed = await parseJsonResponse<Timeline & { message?: string; error?: string }>(timelineRes);
  if (!statusParsed.ok) throw new Error(statusParsed.error);
  if (!timelineParsed.ok) throw new Error(timelineParsed.error);
  if (!statusRes.ok) throw new Error(statusParsed.data.message ?? statusParsed.data.error ?? "Failed to load status");
  if (!timelineRes.ok) throw new Error(timelineParsed.data.message ?? timelineParsed.data.error ?? "Failed to load timeline");
  return { status: statusParsed.data, timeline: timelineParsed.data };
}

export function MissionControlClient() {
  const searchParams = useSearchParams();
  const queryRunId = searchParams.get("runId") ?? "";

  const [recentRuns, setRecentRuns] = useState<(WorkflowRunSummary & { startedChicago?: string })[]>([]);
  const [sessionReady, setSessionReady] = useState(true);
  const [userRunId, setUserRunId] = useState<string | null>(null);
  const runId = useMemo(() => {
    const fromQuery = queryRunId.trim();
    if (fromQuery) return fromQuery;
    if (userRunId) return userRunId;
    return recentRuns[0]?.runId ?? "";
  }, [queryRunId, userRunId, recentRuns]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [manualId, setManualId] = useState("");
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [statusPayload, setStatusPayload] = useState<WorkflowStatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingRecent, setLoadingRecent] = useState(true);
  const [polling, setPolling] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingRecent(true);
      try {
        const res = await fetch("/api/workflows/recent");
        if (res.status === 401) {
          if (!cancelled) {
            setSessionReady(false);
            setRecentRuns([]);
          }
          return;
        }
        const json = (await res.json()) as { runs?: (WorkflowRunSummary & { startedChicago?: string })[]; message?: string };
        if (!res.ok) throw new Error(json.message ?? "Failed to list workflows");
        if (cancelled) return;
        const runs = json.runs ?? [];
        setRecentRuns(runs);
        setSessionReady(true);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to list workflows");
      } finally {
        if (!cancelled) setLoadingRecent(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [queryRunId]);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    (async () => {
      try {
        const payload = await fetchRunPayload(runId);
        if (cancelled) return;
        setStatusPayload(payload.status);
        setTimeline(payload.timeline);
        setError(null);
        if (isTerminalWorkflowStatus(payload.status.status)) setPolling(false);
      } catch (e) {
        if (!cancelled) {
          setTimeline(null);
          setStatusPayload(null);
          setError(e instanceof Error ? e.message : "Load failed");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const terminalStatus = statusPayload ? isTerminalWorkflowStatus(statusPayload.status) : false;
  const activePolling = polling && !terminalStatus;

  useEffect(() => {
    if (!activePolling || !runId) return;
    const intervalId = setInterval(() => {
      void (async () => {
        try {
          const payload = await fetchRunPayload(runId);
          setStatusPayload(payload.status);
          setTimeline(payload.timeline);
          if (isTerminalWorkflowStatus(payload.status.status)) setPolling(false);
        } catch {
          /* keep last good payload while polling */
        }
      })();
    }, 3000);
    return () => clearInterval(intervalId);
  }, [activePolling, runId]);

  const selectRun = useCallback((id: string) => {
    setUserRunId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("runId", id);
    window.history.replaceState({}, "", url.toString());
  }, []);

  const pipelineEvents = useMemo(() => {
    if (!timeline) return [];
    return buildPipelineEvents({
      steps: timeline.steps,
      tools: timeline.toolExecutions,
      humanLabels: humanPipelineLabels(statusPayload),
    });
  }, [timeline, statusPayload]);

  const formatUsd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

  if (loadingRecent) return <LoadingSkeleton rows={4} />;

  if (!sessionReady) {
    return (
      <EmptyState
        title="No demo session"
        description="Initialize a demo session from Overview or Service Desk, then return to Mission Control."
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card className="shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Workflow runs in this session</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {recentRuns.length === 0 ? (
            <EmptyState
              title="No workflow runs yet"
              description="Start a booking in AI Service Desk or report a disruption in Recovery Center."
            />
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="workflow-select" className="sr-only">
                Select workflow run
              </Label>
              <select
                id="workflow-select"
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                value={runId}
                onChange={(e) => selectRun(e.target.value)}
              >
                {recentRuns.map((run) => (
                  <option key={run.runId} value={run.runId}>
                    {run.workflowType} · {run.status} · {run.executionMode ?? "mode n/a"} ·{" "}
                    {run.startedChicago ?? run.startedAt}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {queryRunId ? "URL runId takes precedence over auto-selection." : "Latest workflow loaded automatically."}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setAdvancedOpen((v) => !v)}>
              {advancedOpen ? "Hide" : "Manual run ID lookup"}
            </Button>
            {statusPayload && !isTerminalWorkflowStatus(statusPayload.status) ? (
              <Button type="button" size="sm" variant={polling ? "default" : "secondary"} onClick={() => setPolling((v) => !v)}>
                {polling ? "Polling…" : "Poll active run"}
              </Button>
            ) : null}
            {runId ? (
              <Button type="button" size="sm" variant="ghost" className="font-mono text-xs" onClick={() => navigator.clipboard.writeText(runId)}>
                <Copy className="size-3" />
                {shortRunId(runId)}
              </Button>
            ) : null}
          </div>

          {advancedOpen ? (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Input
                className="min-w-64 flex-1 font-mono text-xs"
                placeholder="Paste workflow UUID"
                value={manualId}
                onChange={(e) => setManualId(e.target.value)}
                aria-label="Manual workflow run ID"
              />
              <Button type="button" variant="outline" size="sm" onClick={() => manualId.trim() && selectRun(manualId.trim())}>
                Load ID
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {runId && !statusPayload && !error ? <LoadingSkeleton rows={3} /> : null}

      {statusPayload ? (
        <>
          <Card className="shadow-none">
            <CardContent className="space-y-4 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={workflowStatusTone(statusPayload.status)}>{statusPayload.status}</StatusBadge>
                <StatusBadge tone="info">{statusPayload.workflowType}</StatusBadge>
                {statusPayload.executionMode ? <ExecutionModeBadge mode={statusPayload.executionMode} /> : null}
              </div>
              <WorkflowTimeline nodes={statusPayload.workflowType === "recovery" ? RECOVERY_WORKFLOW_MAP : BOOKING_WORKFLOW_MAP} />
              {statusPayload.workflowType === "recovery" && statusPayload.impact ? (
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    Disruption exposure: <strong>{statusPayload.impact.affectedCount}</strong> appointments ·{" "}
                    {formatUsd(statusPayload.impact.scheduledValueAtRiskCents)} scheduled booking value at risk
                  </p>
                  {runId ? (
                    <Link href={buildRecoveryImpactHref(runId)} className="font-medium text-primary hover:underline">
                      View Business Impact metrics
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Execution pipeline</h2>
            <p className="text-xs text-muted-foreground">Persisted agent steps, tools, and approval gates only — no LLM calls from this view.</p>
            <ExecutionPipeline events={pipelineEvents} />
          </section>

          <ToolExecutionsTable tools={timeline?.toolExecutions ?? []} />

          <details className="rounded-lg border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">Agent step summaries</summary>
            <ul className="mt-3 space-y-2">
              {(timeline?.steps ?? []).map((step) => (
                <li key={`${step.step_order}-${step.agent_name}`} className="rounded-md border p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{step.agent_name}</span>
                    <span className="text-xs text-muted-foreground">{step.phase}</span>
                  </div>
                  <p className="mt-1">{step.summary}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Model:{" "}
                    {step.output_json?.model != null && step.output_json.model !== ""
                      ? String(step.output_json.model)
                      : "not recorded"}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : null}
    </div>
  );
}