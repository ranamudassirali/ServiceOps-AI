"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LifeBuoy, RotateCcw } from "lucide-react";

import { ErrorState } from "@/components/design-system/error-state";
import { EmptyState } from "@/components/design-system/empty-state";
import { MetricCard } from "@/components/design-system/metric-card";
import { MetricGridSkeleton } from "@/components/design-system/loading-skeleton";
import { StatusBadge, workflowStatusTone } from "@/components/design-system/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatUsdFromCents } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import { ensureDemoSessionInitialized } from "@/lib/customer/demo-session-bootstrap";
import { demoSessionBootstrapFailureMessage } from "@/lib/customer/demo-session-boot-feedback";

type OverviewPayload = {
  hasSession: boolean;
  workspace: string;
  generatedAtChicago: string;
  metrics: {
    totalAppointments: number;
    scheduledAppointments: number;
    activeOnRoster: number;
    unavailableTechnicians: number;
    totalTechnicians: number;
    activeDisruptions: number;
    pendingApprovals: number;
    awaitingApprovalWorkflows: number;
    completedWorkflows: number;
    originalDisruptionExposureCents: number | null;
    remainingBookingValueAtRiskCents: number | null;
    scheduledValuePreservedCents: number | null;
    recoveryApplied: boolean;
    recoveryRecoveredCount: number | null;
    recoveryUnresolvedCount: number | null;
  };
  upcomingAppointments: Array<{
    id: string;
    customerName: string;
    serviceName: string;
    technicianName: string;
    scheduledChicago: string;
    status: string;
    quotedPriceCents: number;
  }>;
  recentWorkflows: Array<{
    id: string;
    shortId: string;
    workflowType: string;
    status: string;
    startedChicago: string;
  }>;
};

async function launchMarcusScenario(): Promise<string> {
  const sessionBoot = await ensureDemoSessionInitialized();
  if (!sessionBoot.ok) {
    throw new Error(demoSessionBootstrapFailureMessage(sessionBoot) ?? "Session required");
  }
  const preset = await fetch("/api/recovery/disruptions/marcus-preset", { method: "POST" });
  if (!preset.ok) {
    const json = await preset.json();
    throw new Error(json.message ?? "Marcus preset failed");
  }
  return "/recovery";
}

export function OverviewClient() {
  const router = useRouter();
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsSession, setNeedsSession] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/overview");
      if (res.status === 401) {
        setNeedsSession(true);
        setData(null);
        return;
      }
      const json = (await res.json()) as OverviewPayload & { message?: string };
      if (!res.ok) throw new Error(json.message ?? "Failed to load overview");
      setNeedsSession(false);
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load overview");
    } finally {
      setLoading(false);
    }
  }, []);

  const initSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sessionBoot = await ensureDemoSessionInitialized();
      if (!sessionBoot.ok) {
        throw new Error(demoSessionBootstrapFailureMessage(sessionBoot) ?? "Session init failed");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Session init failed");
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/overview");
        if (cancelled) return;
        if (res.status === 401) {
          setNeedsSession(true);
          setData(null);
          return;
        }
        const json = (await res.json()) as OverviewPayload & { message?: string };
        if (!res.ok) throw new Error(json.message ?? "Failed to load overview");
        setNeedsSession(false);
        setData(json);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load overview");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading && !data) {
    return <MetricGridSkeleton />;
  }

  if (needsSession) {
    return (
      <EmptyState
        title="Demo session not started"
        description="Initialize an isolated Texas Comfort HVAC workspace to load operational metrics from your session database."
        action={
          <Button type="button" onClick={() => void initSession()}>
            Initialize demo session
          </Button>
        }
      />
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void load()} />;
  }

  if (!data) return null;

  const { metrics } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">{data.workspace}</span>
          {" · "}
          Snapshot {data.generatedAtChicago} (America/Chicago)
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Total appointments" value={metrics.totalAppointments} hint="Session scope" />
        <MetricCard label="Scheduled / confirmed" value={metrics.scheduledAppointments} />
        <MetricCard
          label="Active on roster"
          value={`${metrics.activeOnRoster} / ${metrics.totalTechnicians}`}
          hint={`${metrics.unavailableTechnicians} unavailable for dispatch`}
        />
        <MetricCard label="Active disruptions" value={metrics.activeDisruptions} tone={metrics.activeDisruptions ? "warning" : "default"} />
        <MetricCard
          label="Approvals pending"
          value={`${metrics.pendingApprovals} records · ${metrics.awaitingApprovalWorkflows} workflows`}
        />
        <MetricCard label="Completed workflows" value={metrics.completedWorkflows} tone="success" />
        <MetricCard
          label="Original disruption exposure"
          value={
            metrics.originalDisruptionExposureCents != null
              ? formatUsdFromCents(metrics.originalDisruptionExposureCents)
              : "—"
          }
          hint="Historical analysis from latest recovery run"
        />
        <MetricCard
          label={metrics.recoveryApplied ? "Remaining booking value at risk" : "Planned exposure (selected strategy)"}
          value={
            metrics.remainingBookingValueAtRiskCents != null
              ? formatUsdFromCents(metrics.remainingBookingValueAtRiskCents)
              : "—"
          }
          tone={metrics.remainingBookingValueAtRiskCents ? "warning" : "default"}
        />
        {metrics.recoveryApplied ? (
          <MetricCard
            label="Value preserved (applied)"
            value={
              metrics.scheduledValuePreservedCents != null
                ? formatUsdFromCents(metrics.scheduledValuePreservedCents)
                : "—"
            }
            hint={`${metrics.recoveryRecoveredCount ?? 0} recovered · ${metrics.recoveryUnresolvedCount ?? 0} unresolved`}
            tone="success"
            className="sm:col-span-2"
          />
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/service-desk" className={cn(buttonVariants())}>
          <LifeBuoy className="size-4" data-icon="inline-start" />
          AI Service Desk
        </Link>
        <Link href="/recovery" className={cn(buttonVariants({ variant: "outline" }))}>
          <RotateCcw className="size-4" data-icon="inline-start" />
          Recovery Center
        </Link>
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            void launchMarcusScenario()
              .then((href) => router.push(href))
              .catch((e) => setError(e.message))
          }
        >
          Marcus Rivera recovery demo
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Upcoming appointments</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.upcomingAppointments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming scheduled appointments in this session.</p>
            ) : (
              data.upcomingAppointments.map((a) => (
                <div key={a.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                  <div>
                    <p className="text-sm font-medium">{a.customerName}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.serviceName} · {a.technicianName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{a.scheduledChicago}</p>
                  </div>
                  <div className="text-right">
                    <StatusBadge tone={workflowStatusTone(a.status)}>{a.status.replaceAll("_", " ")}</StatusBadge>
                    <p className="mt-1 text-xs tabular-nums">{formatUsdFromCents(a.quotedPriceCents)}</p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Recent workflow activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.recentWorkflows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No workflow runs yet. Start from Service Desk or Recovery.</p>
            ) : (
              data.recentWorkflows.map((w) => (
                <WorkflowActivityRow key={w.id} workflow={w} />
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {metrics.activeDisruptions > 0 || metrics.pendingApprovals > 0 ? (
        <Card className="border-warning/40 bg-warning/10 shadow-none">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p className="text-warning-foreground">
              Operational attention: {metrics.activeDisruptions} active disruption
              {metrics.activeDisruptions === 1 ? "" : "s"}
              {metrics.pendingApprovals > 0 ? ` · ${metrics.pendingApprovals} pending approval(s)` : ""}.
            </p>
            <Link href="/recovery" className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
              Open Recovery Center
              <ArrowRight className="size-4" data-icon="inline-end" />
            </Link>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function WorkflowActivityRow({ workflow }: { workflow: OverviewPayload["recentWorkflows"][number] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
      <div>
        <p className="text-sm font-medium capitalize">{workflow.workflowType} workflow</p>
        <p className="text-xs text-muted-foreground">{workflow.startedChicago}</p>
        <button
          type="button"
          className="font-mono text-[10px] text-muted-foreground underline-offset-2 hover:underline"
          title={workflow.id}
          onClick={() => navigator.clipboard.writeText(workflow.id)}
        >
          {workflow.shortId} · copy ID
        </button>
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge tone={workflowStatusTone(workflow.status)}>{workflow.status.replaceAll("_", " ")}</StatusBadge>
        <Link
          href={`/mission-control?runId=${encodeURIComponent(workflow.id)}`}
          className="text-xs font-medium text-primary hover:underline"
        >
          Inspect
        </Link>
      </div>
    </div>
  );
}