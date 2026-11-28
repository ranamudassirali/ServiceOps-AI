"use client";

import { useCallback, useState } from "react";

import { EmptyState } from "@/components/design-system/empty-state";
import { ErrorState } from "@/components/design-system/error-state";
import { MetricCard } from "@/components/design-system/metric-card";
import { formatUsdFromCents } from "@/lib/format/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type ImpactPayload = {
  mode?: string;
  workflowStatus?: string;
  proposedMetrics?: Record<string, number>;
  appliedMetrics?: Record<string, number>;
};

function readRunIdFromUrl(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("runId") ?? "";
}

export function BusinessImpactClient() {
  const [runId, setRunId] = useState(readRunIdFromUrl);
  const [data, setData] = useState<ImpactPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!runId.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/recovery/impact?workflowRunId=${encodeURIComponent(runId)}`);
      const json = (await res.json()) as ImpactPayload & { message?: string };
      if (!res.ok) throw new Error(json.message ?? "Load failed");
      setData(json);
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, [runId]);

  const proposed = data?.proposedMetrics;
  const applied = data?.appliedMetrics ?? (data?.mode === "applied" ? data?.proposedMetrics : undefined);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-64 flex-1"
          placeholder="Recovery workflow run ID"
          value={runId}
          onChange={(e) => setRunId(e.target.value)}
          aria-label="Recovery workflow run ID"
        />
        <Button type="button" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? "Loading…" : "Load metrics"}
        </Button>
      </div>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!data && !error ? (
        <EmptyState
          title="Load a recovery workflow"
          description="Enter a recovery workflow run ID from Recovery Center or Mission Control to view grounded impact metrics."
        />
      ) : null}

      {data && proposed ? (
        <>
          <p className="text-sm text-muted-foreground">
            Mode: <strong className="text-foreground">{String(data.mode)}</strong>
            {data.workflowStatus ? ` · Workflow status: ${data.workflowStatus}` : ""}. Monetary values are{" "}
            <strong>scheduled booking value</strong>, not collected revenue.
          </p>

          <ImpactMetricsSection title="Proposed recovery" metrics={proposed} />
          {applied ? <ImpactMetricsSection title="Applied recovery" metrics={applied} /> : null}

          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base">Appointment outcomes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <BarCompare
                label="Recovered vs unresolved"
                leftLabel="Recovered"
                left={proposed.recoveredCount ?? 0}
                rightLabel="Unresolved"
                right={proposed.unresolvedCount ?? 0}
              />
              <BarCompare
                label="Preserved vs remaining booking value"
                leftLabel="Preserved"
                left={proposed.scheduledValuePreservedCents ?? 0}
                rightLabel="At risk"
                right={proposed.scheduledValueStillAtRiskCents ?? 0}
                currency
              />
              <BarCompare
                label="Same-time vs rescheduled"
                leftLabel="Same-time"
                left={proposed.sameTimeReassignmentCount ?? 0}
                rightLabel="Rescheduled"
                right={proposed.rescheduledCount ?? 0}
              />
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function ImpactMetricsSection({ title, metrics }: { title: string; metrics: Record<string, number> }) {
  const rate =
    metrics.affectedCount > 0
      ? `${Math.round((100 * (metrics.recoveredCount ?? 0)) / metrics.affectedCount)}%`
      : "—";

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Affected appointments" value={metrics.affectedCount ?? "—"} />
        <MetricCard label="Recovered" value={metrics.recoveredCount ?? "—"} tone="success" />
        <MetricCard label="Unresolved" value={metrics.unresolvedCount ?? "—"} tone={metrics.unresolvedCount ? "warning" : "default"} />
        <MetricCard label="Recovery rate" value={rate} />
        <MetricCard
          label="Scheduled value at risk"
          value={formatUsdFromCents(metrics.scheduledValueAtRiskCents)}
        />
        <MetricCard label="Value preserved" value={formatUsdFromCents(metrics.scheduledValuePreservedCents)} tone="success" />
        <MetricCard label="Remaining at risk" value={formatUsdFromCents(metrics.scheduledValueStillAtRiskCents)} />
        <MetricCard label="Average delay (min)" value={metrics.averageDelayMinutes ?? "—"} />
      </div>
    </div>
  );
}

function BarCompare({
  label,
  leftLabel,
  left,
  rightLabel,
  right,
  currency,
}: {
  label: string;
  leftLabel: string;
  left: number;
  rightLabel: string;
  right: number;
  currency?: boolean;
}) {
  const total = left + right || 1;
  const leftPct = Math.round((100 * left) / total);
  const rightPct = 100 - leftPct;
  const fmt = (v: number) => (currency ? formatUsdFromCents(v) : String(v));

  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-muted">
        <div className="bg-primary" style={{ width: `${leftPct}%` }} title={`${leftLabel}: ${fmt(left)}`} />
        <div className="bg-warning" style={{ width: `${rightPct}%` }} title={`${rightLabel}: ${fmt(right)}`} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>
          {leftLabel}: {fmt(left)}
        </span>
        <span>
          {rightLabel}: {fmt(right)}
        </span>
      </div>
    </div>
  );
}