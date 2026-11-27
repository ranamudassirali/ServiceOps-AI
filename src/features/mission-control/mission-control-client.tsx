"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type Timeline = {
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

export function MissionControlClient() {
  const [runId, setRunId] = useState("");
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);

  const load = useCallback(async () => {
    if (!runId.trim()) return;
    try {
      const [statusRes, timelineRes] = await Promise.all([
        fetch(`/api/workflows/${runId}`),
        fetch(`/api/workflows/${runId}/timeline`),
      ]);
      const statusJson = await statusRes.json();
      const timelineJson = await timelineRes.json();
      if (!statusRes.ok) throw new Error(statusJson.message ?? "Failed to load status");
      if (!timelineRes.ok) throw new Error(timelineJson.message ?? "Failed to load timeline");
      setStatus(statusJson.status);
      setTimeline(timelineJson);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    }
  }, [runId]);

  useEffect(() => {
    if (!polling || !runId) return;
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [polling, runId, load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-64 flex-1 rounded-md border px-3 py-2 text-sm"
          placeholder="Paste workflow run ID from Service Desk"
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

      {status && (
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">Workflow status</span>
          <Badge>{status}</Badge>
        </div>
      )}

      {timeline && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Agent steps</h2>
            <ul className="space-y-2">
              {timeline.steps.map((step) => (
                <li key={`${step.step_order}-${step.agent_name}`} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{step.agent_name}</span>
                    <span className="text-xs text-muted-foreground">{step.phase}</span>
                  </div>
                  <p className="mt-1">{step.summary}</p>
                  {step.output_json && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Model: {String(step.output_json.model ?? "n/a")} · Mode:{" "}
                      {String(step.output_json.executionMode ?? "n/a")}
                      {step.output_json.simulated === true ? " (simulated)" : ""}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Tool executions</h2>
            <ul className="space-y-2">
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