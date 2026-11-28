"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  execution?: { appliedCount?: number; unresolvedCount?: number };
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

  return (
    <div className="space-y-8">
      <p className="text-sm text-muted-foreground">
        Workflow B — report a disruption, analyze grounded impact, compare strategies, approve, and apply recovery
        transactionally. LLM runs in mock mode during tests and local dev unless explicitly enabled live.
      </p>

      {hydrating && <p className="text-sm text-muted-foreground">Loading session disruptions…</p>}
      {info && <p className="text-sm text-primary">{info}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {activeDisruptions.length > 0 && (
        <section className="space-y-2 rounded-md border border-dashed p-4">
          <h2 className="text-sm font-medium">Active disruptions in this session</h2>
          <ul className="space-y-2">
            {activeDisruptions.map((d) => {
              const tech = technicians.find((t) => t.id === d.technicianId);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    className={`w-full rounded-md border p-2 text-left text-sm ${disruptionId === d.id ? "border-primary bg-muted/40" : ""}`}
                    onClick={() => void selectDisruption(d.id)}
                    disabled={busy}
                  >
                    <span className="font-medium">{tech?.employeeCode ?? "Tech"}</span>
                    <span className="text-muted-foreground"> — {d.reason.slice(0, 80)}</span>
                    <br />
                    <code className="text-xs">{d.id}</code>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3 rounded-md border p-4">
        <h2 className="text-lg font-medium">1. Report disruption</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={reportMarcusPreset}>
            One-click: Marcus Rivera (TCH-07)
          </Button>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <select
            className="rounded-md border px-2 py-2 text-sm"
            value={technicianId}
            onChange={(e) => setTechnicianId(e.target.value)}
            aria-label="Technician"
          >
            <option value="">Select technician…</option>
            {technicians.map((t) => (
              <option key={t.id} value={t.id}>
                {t.employeeCode} — {t.name}
              </option>
            ))}
          </select>
          <input
            className="rounded-md border px-2 py-2 text-sm"
            placeholder="Unavailability reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <Button type="button" disabled={busy || !technicianId || reason.length < 3} onClick={reportDisruption}>
          Report disruption
        </Button>
        {disruptionId && (
          <p className="text-xs text-muted-foreground">
            Disruption ID: <code className="text-foreground">{disruptionId}</code> (appointments not auto-rescheduled)
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-md border p-4">
        <h2 className="text-lg font-medium">2. Impact &amp; recovery analysis</h2>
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
          </p>
        )}
      </section>

      {state?.strategies && state.strategies.length > 0 && (
        <section className="space-y-3 rounded-md border p-4">
          <h2 className="text-lg font-medium">3. Strategies</h2>
          {state.recommendation?.strategiesConverged && (
            <p className="text-sm text-amber-700">Strategies converged to the same feasible assignment set.</p>
          )}
          <p className="text-sm">{state.recommendation?.rationale}</p>
          <div className="grid gap-2 md:grid-cols-3">
            {state.strategies.map((s) => (
              <label
                key={s.strategyId}
                className={`cursor-pointer rounded-md border p-3 text-sm ${selectedStrategy === s.strategyId ? "border-primary" : ""}`}
              >
                <input
                  type="radio"
                  name="strategy"
                  className="mr-2"
                  checked={selectedStrategy === s.strategyId}
                  onChange={() => setSelectedStrategy(s.strategyId)}
                />
                <span className="font-medium">{s.strategyId.replaceAll("_", " ")}</span>
                {s.convergedSameAs && (
                  <Badge variant="outline" className="ml-2">
                    same as {s.convergedSameAs}
                  </Badge>
                )}
                <ul className="mt-2 text-xs text-muted-foreground">
                  <li>Recovered: {s.metrics.recoveredCount}</li>
                  <li>Unresolved: {s.metrics.unresolvedCount}</li>
                  <li>Value preserved: {formatUsd(s.metrics.scheduledValuePreservedCents as number)}</li>
                  <li>Avg delay: {s.metrics.averageDelayMinutes} min</li>
                </ul>
              </label>
            ))}
          </div>
        </section>
      )}

      {state?.supervisor && (
        <section className="space-y-2 rounded-md border p-4">
          <h2 className="text-lg font-medium">4. Supervisor validation</h2>
          <Badge variant={state.supervisor.decision === "accept" ? "default" : "destructive"}>
            {state.supervisor.decision}
          </Badge>
          <p className="text-sm">{state.supervisor.summary}</p>
          {state.supervisor.findings?.map((f) => (
            <p key={f.code} className="text-xs text-destructive">
              {f.code}: {f.message}
            </p>
          ))}
        </section>
      )}

      <section className="space-y-2 rounded-md border p-4">
        <h2 className="text-lg font-medium">5. Manager approval</h2>
        <p className="text-sm text-muted-foreground">Status: {workflowStatus ?? "—"}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy || !runId || workflowStatus !== "awaiting_approval"}
            onClick={approve}
          >
            Approve &amp; apply
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !runId || workflowStatus !== "awaiting_approval"}
            onClick={reject}
          >
            Reject
          </Button>
          <Link href="/dispatch" className="inline-flex h-9 items-center rounded-md border px-3 text-sm">
            Dispatch Board
          </Link>
          <Link href="/impact" className="inline-flex h-9 items-center rounded-md border px-3 text-sm">
            Business impact
          </Link>
        </div>
        {state?.execution && (
          <p className="text-sm">
            Applied {state.execution.appliedCount ?? 0} job(s); unresolved{" "}
            {state.execution.unresolvedCount ?? 0}.
          </p>
        )}
      </section>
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
              {a.customerName} — {a.status} — {new Date(a.scheduledStart).toLocaleString()}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}