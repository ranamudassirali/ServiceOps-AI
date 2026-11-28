"use client";

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";

export function BusinessImpactClient() {
  const [runId, setRunId] = useState("");
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!runId.trim()) return;
    setError(null);
    const res = await fetch(`/api/recovery/impact?workflowRunId=${encodeURIComponent(runId)}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.message ?? "Load failed");
    setData(json);
  }, [runId]);

  const metrics = (data?.proposedMetrics ?? data?.appliedMetrics) as Record<string, number> | undefined;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Metrics are grounded in recovery plan assignments — scheduled booking value, not collected revenue.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-64 flex-1 rounded-md border px-3 py-2 text-sm"
          placeholder="Recovery workflow run ID"
          value={runId}
          onChange={(e) => setRunId(e.target.value)}
        />
        <Button type="button" variant="outline" onClick={() => void load().catch((e) => setError(e.message))}>
          Load metrics
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {data && (
        <div className="rounded-md border p-4 text-sm">
          <p>
            Mode: <strong>{String(data.mode)}</strong> · Workflow: {String(data.workflowStatus ?? "—")}
          </p>
          {metrics && (
            <ul className="mt-3 grid gap-1 md:grid-cols-2">
              <li>Affected: {metrics.affectedCount}</li>
              <li>Recovered: {metrics.recoveredCount}</li>
              <li>Unresolved: {metrics.unresolvedCount}</li>
              <li>
                Recovery rate:{" "}
                {metrics.affectedCount
                  ? `${Math.round((100 * (metrics.recoveredCount ?? 0)) / metrics.affectedCount)}%`
                  : "—"}
              </li>
              <li>Value at risk: ${((metrics.scheduledValueAtRiskCents ?? 0) / 100).toFixed(2)}</li>
              <li>Value preserved: ${((metrics.scheduledValuePreservedCents ?? 0) / 100).toFixed(2)}</li>
              <li>Still at risk: ${((metrics.scheduledValueStillAtRiskCents ?? 0) / 100).toFixed(2)}</li>
              <li>Average delay (min): {metrics.averageDelayMinutes}</li>
              <li>Same-time reassignments: {metrics.sameTimeReassignmentCount}</li>
              <li>Rescheduled: {metrics.rescheduledCount}</li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}