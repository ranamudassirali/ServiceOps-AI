"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { buildRecoveryImpactHref } from "@/features/impact/business-impact-loading";
import { SectionHeader } from "@/components/design-system/section-header";
import { StrategyCard } from "@/components/design-system/strategy-card";
import { ErrorState } from "@/components/design-system/error-state";
import { MetricCard } from "@/components/design-system/metric-card";
import { StatusBadge, workflowStatusTone } from "@/components/design-system/status-badge";
import { RecoveryAssignmentTable } from "@/features/recovery/recovery-assignment-table";
import { RecoveryStepProgress, deriveRecoveryStepIndex } from "@/features/recovery/recovery-step-progress";
import { formatChicagoDateTime } from "@/lib/format/datetime";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  pickActiveDisruptionId,
  readSelectedDisruptionId,
  writeSelectedDisruptionId,
} from "@/features/recovery/recovery-center-storage";

type Technician = { id: string; employeeCode: string; name: string; status: string };

type ActiveDisruption = {
  id: string;
  technicianId: string;
  reason: string;
  status: string;
  unavailableFrom: string;
  unavailableUntil: string | null;
  createdAt: string;
};

type WorkflowState = {
  impact?: {
    affectedCount: number;
    scheduledValueAtRiskCents: number;
    appointmentSummaries?: Array<{ id: string; customerName: string; scheduledStart: string; status: string }>;
  };
  strategies?: Array<{
    strategyId: string;
    recoveryPlanId: string;
    metrics: Record<string, number>;
    convergedSameAs?: string;
  }>;
  recommendation?: { recommendedStrategyId: string; rationale: string; strategiesConverged?: boolean };
  supervisor?: { decision: string; summary: string; findings: Array<{ code: string; message: string }> };
  selectedStrategyId?: string;
  selectedPlanId?: string;
  execution?: { applied?: boolean; appliedCount?: number; unresolvedCount?: number };
  status?: string;
  failure?: { message?: string; category?: string };
};

type DisruptionContextResponse = {
  disruption: ActiveDisruption;
  latestWorkflow: {
    runId: string;
    status: string;
    state: WorkflowState;
    startedAt: string;
  } | null;
};

export function RecoveryCenterClient() {
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [technicianId, setTechnicianId] = useState("");
  const [reason, setReason] = useState("");
  const [activeDisruptions, setActiveDisruptions] = useState<ActiveDisruption[]>([]);
  const [disruptionId, setDisruptionId] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [state, setState] = useState<WorkflowState | null>(null);
  const [workflowStatus, setWorkflowStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedStrategy, setSelectedStrategy] = useState<string>("");
  const [hydrating, setHydrating] = useState(true);

  const applyWorkflowFromContext = useCallback((ctx: DisruptionContextResponse) => {
    setDisruptionId(ctx.disruption.id);
    writeSelectedDisruptionId(ctx.disruption.id);
    setTechnicianId(ctx.disruption.technicianId);
    if (ctx.latestWorkflow) {
      setRunId(ctx.latestWorkflow.runId);
      setWorkflowStatus(ctx.latestWorkflow.status);
      setState(ctx.latestWorkflow.state);
      setSelectedStrategy(
        ctx.latestWorkflow.state?.selectedStrategyId ??
          ctx.latestWorkflow.state?.recommendation?.recommendedStrategyId ??
          "",
      );
    } else {
      setRunId(null);
      setWorkflowStatus(null);
      setState(null);
      setSelectedStrategy("");
    }
  }, []);

  const loadDisruptionContext = useCallback(
    async (id: string, options?: { infoMessage?: string }) => {
      const res = await fetch(`/api/recovery/disruptions/${id}`);
      const data = (await res.json()) as DisruptionContextResponse & { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message ?? data.error ?? "Failed to load disruption");
      applyWorkflowFromContext(data);
      if (options?.infoMessage) setInfo(options.infoMessage);
    },
    [applyWorkflowFromContext],
  );

  const refreshActiveDisruptionList = useCallback(async () => {
    const res = await fetch("/api/recovery/disruptions");
    const data = await res.json();
    if (!res.ok) throw new Error(data.message ?? data.error ?? "Failed to load disruptions");
    const list = (data.disruptions ?? []) as ActiveDisruption[];
    setActiveDisruptions(list);
    return list;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialSession() {
      setHydrating(true);
      try {
        const [techRes, disRes] = await Promise.all([
          fetch("/api/recovery/technicians"),
          fetch("/api/recovery/disruptions"),
        ]);
        const techData = await techRes.json();
        const disData = await disRes.json();
        if (!techRes.ok) throw new Error(techData.message ?? "Failed to load technicians");
        if (!disRes.ok) throw new Error(disData.message ?? "Failed to load disruptions");
        if (cancelled) return;

        setTechnicians(techData.technicians ?? []);
        const list = (disData.disruptions ?? []) as ActiveDisruption[];
        setActiveDisruptions(list);

        const pick = pickActiveDisruptionId(readSelectedDisruptionId(), list);
        if (pick) {
          const ctxRes = await fetch(`/api/recovery/disruptions/${pick}`);
          const ctxData = (await ctxRes.json()) as DisruptionContextResponse & { message?: string };
          if (!ctxRes.ok) throw new Error(ctxData.message ?? "Failed to load disruption");
          if (cancelled) return;
          applyWorkflowFromContext(ctxData);
          setInfo("Existing disruption loaded. You can resume recovery analysis.");
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Session hydration failed");
      } finally {
        if (!cancelled) setHydrating(false);
      }
    }

    void loadInitialSession();
    return () => {
      cancelled = true;
    };
  }, [applyWorkflowFromContext]);

  const refreshWorkflow = useCallback(async (id: string) => {
    const res = await fetch(`/api/recovery/workflows/${id}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message ?? "Workflow load failed");
    setWorkflowStatus(data.status);
    setState(data.state as WorkflowState);
    setSelectedStrategy(data.state?.selectedStrategyId ?? data.state?.recommendation?.recommendedStrategyId ?? "");
  }, []);

  const selectDisruption = async (id: string) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await loadDisruptionContext(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Selection failed");
    } finally {
      setBusy(false);
    }
  };

  const reportMarcusPreset = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/recovery/disruptions/marcus-preset", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error);
      await loadDisruptionContext(data.disruptionId, {
        infoMessage:
          data.message ??
          (data.reused
            ? "Existing disruption loaded. You can resume recovery analysis."
            : "Marcus Rivera disruption reported."),
      });
      await refreshActiveDisruptionList();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Preset failed");
    } finally {
      setBusy(false);
    }
  };

  const reportDisruption = async () => {
    if (!technicianId || !reason.trim()) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const from = new Date();
    from.setUTCHours(from.getUTCHours() + 1, 0, 0, 0);
    const until = new Date(from);
    until.setUTCDate(until.getUTCDate() + 7);
    try {
      const res = await fetch("/api/recovery/disruptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          technicianId,
          reason,
          unavailableFrom: from.toISOString(),
          unavailableUntil: until.toISOString(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error);
      await loadDisruptionContext(data.disruptionId);
      await refreshActiveDisruptionList();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Disruption failed");
    } finally {
      setBusy(false);
    }
  };

  const startAnalysis = async () => {
    if (!disruptionId) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/recovery/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          disruptionId,
          idempotencyKey: `recovery-${disruptionId.slice(0, 8)}-analyze-${Date.now().toString(36)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error);
      setRunId(data.runId);
      setWorkflowStatus(data.status);
      setState(data.state as WorkflowState);
      setSelectedStrategy(data.state?.recommendation?.recommendedStrategyId ?? "");
      await loadDisruptionContext(disruptionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed");
      if (disruptionId) {
        try {
          await loadDisruptionContext(disruptionId);
        } catch {
          // keep primary error
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!runId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/recovery/workflows/${runId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategyId: selectedStrategy || undefined,
          idempotencyKey: `approve-${runId.slice(0, 8)}-${Date.now().toString(36)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.code);
      await refreshWorkflow(runId);
      if (disruptionId) await loadDisruptionContext(disruptionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Approve failed");
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (!runId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/recovery/workflows/${runId}/reject`, { method: "POST", body: "{}" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? data.error);
      await refreshWorkflow(runId);
      if (disruptionId) await loadDisruptionContext(disruptionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reject failed");
    } finally {
      setBusy(false);
    }
  };

  const formatUsd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
  const analysisLocked = workflowStatus === "awaiting_approval" || workflowStatus === "completed";
  const canStartAnalysis = Boolean(disruptionId) && !busy && !hydrating && !analysisLocked;
  const failedPriorRun = workflowStatus === "failed" || workflowStatus === "running";
  const isCompleted = workflowStatus === "completed";
  const techMap = useMemo(
    () => new Map(technicians.map((t) => [t.id, `${t.employeeCode} — ${t.name}`])),
    [technicians],
  );
  const activeDisruption = activeDisruptions.find((d) => d.id === disruptionId);
  const activeTech = technicians.find((t) => t.id === activeDisruption?.technicianId);
  const displayMetrics =
    state?.strategies?.find((s) => s.strategyId === selectedStrategy)?.metrics ??
    state?.strategies?.find((s) => s.strategyId === state.recommendation?.recommendedStrategyId)?.metrics;
  const planId =
    state?.selectedPlanId ??
    state?.strategies?.find((s) => s.strategyId === selectedStrategy)?.recoveryPlanId ??
    state?.strategies?.find((s) => s.strategyId === state.recommendation?.recommendedStrategyId)?.recoveryPlanId;
  const stepIndex = deriveRecoveryStepIndex({
    disruptionId,
    hasImpact: Boolean(state?.impact),
    hasStrategies: Boolean(state?.strategies?.length),
    hasSupervisor: Boolean(state?.supervisor),
    awaitingApproval: workflowStatus === "awaiting_approval",
    completed: isCompleted,
  });

  return (
    <div className="space-y-6">
      <RecoveryStepProgress currentIndex={stepIndex} completed={isCompleted} />

      {hydrating ? <p className="text-sm text-muted-foreground">Loading session…</p> : null}
      {info ? <p className="text-sm text-primary">{info}</p> : null}
      {error ? <ErrorState message={error} /> : null}

      {isCompleted && state?.execution ? (
        <Card className="border-success/40 bg-success/10 shadow-none">
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="success">Recovery executed</StatusBadge>
              {state.execution.unresolvedCount ? (
                <StatusBadge tone="warning">Partially resolved</StatusBadge>
              ) : (
                <StatusBadge tone="success">Fully resolved</StatusBadge>
              )}
            </div>
            <p className="text-sm">
              Applied <strong>{state.execution.appliedCount ?? 0}</strong> reassignment(s); unresolved{" "}
              <strong>{state.execution.unresolvedCount ?? 0}</strong>.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/dispatch" className="text-sm font-medium text-primary hover:underline">
                Dispatch Board
              </Link>
              {runId ? (
                <Link
                  href={`/mission-control?runId=${encodeURIComponent(runId)}`}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  Mission Control
                </Link>
              ) : null}
              {runId ? (
                <Link
                  href={buildRecoveryImpactHref(runId)}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  Business Impact
                </Link>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {activeDisruption ? (
        <Card className="shadow-none">
          <CardContent className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
            <div>
              <p className="font-medium">{activeTech?.name ?? "Technician"} unavailable</p>
              <p className="text-muted-foreground">{activeDisruption.reason}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                From {formatChicagoDateTime(activeDisruption.unavailableFrom)}
                {activeDisruption.unavailableUntil
                  ? ` · until ${formatChicagoDateTime(activeDisruption.unavailableUntil)}`
                  : ""}{" "}
                · America/Chicago
              </p>
            </div>
            {workflowStatus ? <StatusBadge tone={workflowStatusTone(workflowStatus)}>{workflowStatus}</StatusBadge> : null}
          </CardContent>
        </Card>
      ) : null}

      {activeDisruptions.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {activeDisruptions.map((d) => {
            const tech = technicians.find((t) => t.id === d.technicianId);
            return (
              <Button
                key={d.id}
                type="button"
                size="sm"
                variant={disruptionId === d.id ? "default" : "outline"}
                disabled={busy}
                onClick={() => void selectDisruption(d.id)}
              >
                {tech?.employeeCode ?? "Tech"}
              </Button>
            );
          })}
        </div>
      ) : null}

      {(state?.impact || displayMetrics) && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard label="Affected" value={displayMetrics?.affectedCount ?? state?.impact?.affectedCount ?? "—"} />
          <MetricCard label="Recovered" value={displayMetrics?.recoveredCount ?? "—"} tone="success" />
          <MetricCard
            label="Unresolved"
            value={isCompleted ? (state?.execution?.unresolvedCount ?? displayMetrics?.unresolvedCount ?? "—") : (displayMetrics?.unresolvedCount ?? "—")}
            tone={displayMetrics?.unresolvedCount ? "warning" : "default"}
          />
          <MetricCard
            label="Original exposure"
            value={formatUsd(state?.impact?.scheduledValueAtRiskCents ?? 0)}
            hint="At disruption analysis"
          />
          <MetricCard
            label="Value preserved"
            value={formatUsd((displayMetrics?.scheduledValuePreservedCents as number) ?? 0)}
            tone="success"
          />
          <MetricCard
            label={isCompleted ? "Remaining at risk" : "Exposure in plan"}
            value={formatUsd(
              (displayMetrics?.scheduledValueStillAtRiskCents as number) ??
                (displayMetrics?.scheduledValueAtRiskCents as number) ??
                0,
            )}
            tone="warning"
          />
        </div>
      )}

      <Card className="shadow-none">
        <CardContent className="space-y-3 p-4">
        <SectionHeader step={1} title="Report disruption" description="No appointments change until manager approval." />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={reportMarcusPreset}>
            One-click: Marcus Rivera (TCH-07)
          </Button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <TechnicianSelect technicians={technicians} technicianId={technicianId} setTechnicianId={setTechnicianId} />
          <ReasonInput reason={reason} setReason={setReason} />
        </div>
        <Button type="button" disabled={busy || !technicianId || reason.length < 3} onClick={reportDisruption}>
          Report disruption
        </Button>
        {disruptionId && (
          <p className="text-xs text-muted-foreground">
            Disruption ID: <code className="text-foreground">{disruptionId}</code> (appointments not auto-rescheduled)
          </p>
        )}
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardContent className="space-y-3 p-4">
        <SectionHeader step={2} title="Impact & recovery analysis" />
        <Button type="button" disabled={!canStartAnalysis} onClick={startAnalysis}>
          {failedPriorRun && state ? "Retry recovery analysis" : "Start recovery analysis"}
        </Button>
        {failedPriorRun && state?.failure && (
          <p className="text-xs text-amber-700">
            Previous run did not complete ({state.failure.category ?? "error"}). Retry starts a new analysis without
            creating another disruption.
          </p>
        )}
        {state?.impact && <ImpactSummaryBlock impact={state.impact} formatUsd={formatUsd} />}
        {runId && (
          <p className="text-xs">
            Workflow run: <code>{runId}</code>{" "}
                        <Link href={`/mission-control?runId=${encodeURIComponent(runId)}`} className="underline">
              Mission Control
            </Link>
            {workflowStatus === "completed" ? (
              <>
                {" · "}
                <Link href={buildRecoveryImpactHref(runId)} className="underline">
                  Business Impact
                </Link>
              </>
            ) : null}
          </p>
        )}
        </CardContent>
      </Card>

      {state?.strategies && state.strategies.length > 0 && (
        <Card className="shadow-none">
          <CardContent className="space-y-3 p-4">
          <SectionHeader step={3} title="Compare strategies" />
          {state.recommendation?.strategiesConverged && (
            <p className="text-sm text-warning-foreground">
              Evaluated outcomes are equivalent according to persisted assignment evidence.
            </p>
          )}
          {state.recommendation?.recommendedStrategyId ? (
            <p className="text-xs text-muted-foreground">
              Recommended: <strong className="text-foreground">{state.recommendation.recommendedStrategyId.replaceAll("_", " ")}</strong>
              {selectedStrategy ? (
                <>
                  {" "}
                  · Selected: <strong className="text-foreground">{selectedStrategy.replaceAll("_", " ")}</strong>
                </>
              ) : null}
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{state.recommendation?.rationale}</p>
          <div className="grid gap-3 md:grid-cols-3">
            {state.strategies.map((s) => (
              <StrategyCard
                key={s.strategyId}
                strategyId={s.strategyId}
                metrics={s.metrics}
                recommended={state.recommendation?.recommendedStrategyId === s.strategyId}
                convergedNote={s.convergedSameAs ? `Same assignments as ${s.convergedSameAs}` : undefined}
                selected={selectedStrategy === s.strategyId}
                onSelect={() => setSelectedStrategy(s.strategyId)}
              />
            ))}
          </div>
          {planId ? (
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-semibold">Before and after assignments</h3>
              <RecoveryAssignmentTable planId={planId} techniciansById={techMap} />
            </div>
          ) : null}
          </CardContent>
        </Card>
      )}

      {state?.supervisor && (
        <Card className="shadow-none">
          <CardContent className="space-y-2 p-4">
          <SectionHeader step={4} title="Supervisor validation" />
          <Badge variant={state.supervisor.decision === "accept" ? "default" : "destructive"}>
            {state.supervisor.decision}
          </Badge>
          <p className="text-sm">{state.supervisor.summary}</p>
          {isCompleted ? (
            <p className="text-xs text-muted-foreground">
              Recovery status:{" "}
              <span className="font-medium text-foreground">
                Applied — {state.execution?.appliedCount ?? "—"} appointment update(s)
                {state.execution?.unresolvedCount
                  ? ` · ${state.execution.unresolvedCount} unresolved`
                  : ""}
              </span>
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Approval readiness:{" "}
              {state.supervisor.decision === "accept" ? (
                <span className="font-medium text-success">Ready for manager approval</span>
              ) : (
                <span className="font-medium text-destructive">Not ready — resolve findings first</span>
              )}
            </p>
          )}
          {state.supervisor.findings?.map((f) => (
            <p key={f.code} className="text-xs text-destructive">
              {f.code}: {f.message}
            </p>
          ))}
          </CardContent>
        </Card>
      )}

      {!isCompleted ? (
        <Card className="shadow-none">
          <CardContent className="space-y-2 p-4">
            <SectionHeader
              step={5}
              title="Human approval"
              description="No schedule changes until you approve. Reject stops without mutating appointments."
            />
            {workflowStatus === "awaiting_approval" ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy || !runId} onClick={approve}>
                  Approve &amp; apply recovery
                </Button>
                <Button type="button" variant="outline" disabled={busy || !runId} onClick={reject}>
                  Reject
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Approval actions appear when supervisor validation completes and status is awaiting approval.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function TechnicianSelect({
  technicians,
  technicianId,
  setTechnicianId,
}: {
  technicians: Technician[];
  technicianId: string;
  setTechnicianId: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="recovery-tech">Technician</Label>
      <select
        id="recovery-tech"
        className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
        value={technicianId}
        onChange={(e) => setTechnicianId(e.target.value)}
      >
        <option value="">Select technician…</option>
        {technicians.map((t) => (
          <option key={t.id} value={t.id}>
            {t.employeeCode} — {t.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function ReasonInput({ reason, setReason }: { reason: string; setReason: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="recovery-reason">Disruption reason</Label>
      <Input
        id="recovery-reason"
        placeholder="Unavailability reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </div>
  );
}

function ImpactSummaryBlock({
  impact,
  formatUsd,
}: {
  impact: NonNullable<WorkflowState["impact"]>;
  formatUsd: (c: number) => string;
}) {
  return (
    <div className="space-y-2 text-sm">
      <p>
        Affected appointments: <strong>{impact.affectedCount}</strong> (derived from live session data)
      </p>
      <p>Scheduled booking value at risk: {formatUsd(impact.scheduledValueAtRiskCents)}</p>
      {impact.appointmentSummaries && impact.appointmentSummaries.length > 0 && (
        <ul className="max-h-40 overflow-y-auto text-xs text-muted-foreground">
          {impact.appointmentSummaries.map((a) => (
            <li key={a.id}>
              {a.customerName} — {a.status} — {formatChicagoDateTime(a.scheduledStart)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
