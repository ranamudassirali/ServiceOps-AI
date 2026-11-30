"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { EmptyState } from "@/components/design-system/empty-state";
import { ErrorState } from "@/components/design-system/error-state";
import { MetricCard } from "@/components/design-system/metric-card";
import {
  fetchRecoveryImpactMetrics,
  shouldSkipImpactFetch,
  type RecoveryImpactPayload,
} from "@/features/impact/business-impact-loading";
import { formatUsdFromCents } from "@/lib/format/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/** Remount when URL runId changes so input state matches navigation without effect sync. */
export function BusinessImpactClient() {
  const searchParams = useSearchParams();
  const urlRunId = searchParams.get("runId")?.trim() ?? "";
  return <BusinessImpactClientBody key={urlRunId || "__empty__"} urlRunId={urlRunId} />;
}

function BusinessImpactClientBody({ urlRunId }: { urlRunId: string }) {
  const [runId, setRunId] = useState(urlRunId);
  const [data, setData] = useState<RecoveryImpactPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const inflightRef = useRef<string | null>(null);
  const loadedIdRef = useRef<string | null>(null);
  const requestGenRef = useRef(0);

  const load = useCallback(async (targetId: string, force = false) => {
    const trimmed = targetId.trim();
    if (
      shouldSkipImpactFetch({
        runId: trimmed,
        inflightId: inflightRef.current,
        loadedId: loadedIdRef.current,
        force,
      })
    ) {
      return;
    }

    const generation = ++requestGenRef.current;
    inflightRef.current = trimmed;
    setLoading(true);
    setError(null);
    try {
      const json = await fetchRecoveryImpactMetrics(trimmed);
      if (generation !== requestGenRef.current) return;
      setData(json);
      loadedIdRef.current = trimmed;
    } catch (e) {
      if (generation !== requestGenRef.current) return;
      setData(null);
      loadedIdRef.current = null;
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      if (generation === requestGenRef.current) {
        setLoading(false);
        if (inflightRef.current === trimmed) {
          inflightRef.current = null;
        }
      }
    }
  }, []);

  useEffect(() => {
    const trimmed = urlRunId.trim();
    if (!trimmed) return;
    if (
      shouldSkipImpactFetch({
        runId: trimmed,
        inflightId: inflightRef.current,
        loadedId: loadedIdRef.current,
        force: false,
      })
    ) {
      return;
    }

    const generation = ++requestGenRef.current;
    inflightRef.current = trimmed;
    const controller = new AbortController();
    let cancelled = false;

    void fetchRecoveryImpactMetrics(trimmed, controller.signal)
      .then((json) => {
        if (cancelled || generation !== requestGenRef.current) return;
        setData(json);
        setError(null);
        loadedIdRef.current = trimmed;
      })
      .catch((e) => {
        if (cancelled || generation !== requestGenRef.current) return;
        if (e instanceof Error && e.name === "AbortError") return;
        setData(null);
        loadedIdRef.current = null;
        setError(e instanceof Error ? e.message : "Load failed");
      })
      .finally(() => {
        if (cancelled || generation !== requestGenRef.current) return;
        setLoading(false);
        if (inflightRef.current === trimmed) {
          inflightRef.current = null;
        }
      });

    queueMicrotask(() => {
      if (cancelled || generation !== requestGenRef.current) return;
      setLoading(true);
      setError(null);
    });

    return () => {
      cancelled = true;
      controller.abort();
      requestGenRef.current += 1;
      if (inflightRef.current === trimmed) {
        inflightRef.current = null;
      }
    };
  }, [urlRunId]);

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
        <Button type="button" variant="outline" onClick={() => void load(runId, true)} disabled={loading || !runId.trim()}>
          {loading ? "Loading…" : "Load metrics"}
        </Button>
      </div>

      {loading && !data ? <p className="text-sm text-muted-foreground">Loading impact metrics…</p> : null}

      {error ? <ErrorState message={error} onRetry={() => void load(runId, true)} /> : null}

      {!data && !error && !loading ? (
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