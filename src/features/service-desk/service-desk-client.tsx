"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  canRunBookingPreparation,
  deriveBookingUiPhase,
  isBookingFormLocked,
} from "@/lib/booking-ui/lifecycle";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";
import { ensureDemoSessionInitialized } from "@/lib/customer/demo-session-bootstrap";
import { demoSessionBootstrapFailureMessage } from "@/lib/customer/demo-session-boot-feedback";

type Proposal = {
  customerId?: string;
  customerName?: string;
  serviceCode?: string;
  serviceName?: string;
  quotedPriceCents?: number;
  technicianId?: string;
  technicianName?: string;
  slotStart?: string;
  slotEnd?: string;
  address?: { line1: string; city: string; state: string; postalCode: string };
  booked?: boolean;
  awaitingCustomerConfirmation?: boolean;
  appointmentId?: string;
};

type PrepareResponse = {
  runId: string;
  status: string;
  executionMode: string;
  simulated?: boolean;
  customerFacingResponse?: string;
  clarificationQuestion?: string;
  proposal?: Proposal;
  supervisor?: { decision?: string; summary?: string };
  escalated?: boolean;
  message?: string;
  code?: string;
};

type ConfirmResponse = {
  ok: boolean;
  status?: string;
  appointmentId?: string;
  message?: string;
  code?: string;
  requiresReconfirmation?: boolean;
  replayed?: boolean;
};

const CHICAGO_TZ = "America/Chicago";

function formatChicago(iso?: string): string {
  if (!iso) return "TBD";
  return new Date(iso).toLocaleString("en-US", { timeZone: CHICAGO_TZ });
}

export function ServiceDeskClient() {
  const [request, setRequest] = useState(DEMO_EXAMPLE_REQUESTS[0]!.text);
  const [sessionReady, setSessionReady] = useState(false);
  const [booting, setBooting] = useState(true);
  const [runId, setRunId] = useState<string | null>(null);
  const [result, setResult] = useState<PrepareResponse | null>(null);
  const [confirmResult, setConfirmResult] = useState<ConfirmResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clarification, setClarification] = useState("");
  const prepareInFlight = useRef(false);

  const phase = deriveBookingUiPhase(
    result ? { status: result.status, escalated: result.escalated } : null,
    confirmResult,
    loading,
  );
  const formLocked = isBookingFormLocked(phase);
  const showIntake = phase === "idle" || phase === "declined" || phase === "failed";

  const restoreOperationsWorkflow = useCallback(async () => {
    const res = await fetch("/api/workflows/booking/active");
    if (!res.ok) return;
    const payload = (await res.json()) as { workflow: PrepareResponse & { workflowStatus?: string } | null };
    if (!payload.workflow) return;

    const w = payload.workflow;
    setRunId(w.runId);
    setResult({
      ...w,
      status: w.workflowStatus ?? w.status,
    });
    if (w.status === "completed" || w.proposal?.booked) {
      setConfirmResult({
        ok: true,
        status: "completed",
        appointmentId: w.proposal?.appointmentId,
        message: "Booking already completed.",
      });
    }
  }, []);

  const initSession = useCallback(async () => {
    setBooting(true);
    setError(null);
    try {
      const sessionBoot = await ensureDemoSessionInitialized();
      if (!sessionBoot.ok) {
        throw new Error(demoSessionBootstrapFailureMessage(sessionBoot) ?? "Session init failed");
      }
      setSessionReady(true);
      await restoreOperationsWorkflow();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Session init failed");
    } finally {
      setBooting(false);
    }
  }, [restoreOperationsWorkflow]);

  useEffect(() => {
    let stale = false;
    queueMicrotask(() => {
      if (!stale) void initSession();
    });
    return () => {
      stale = true;
    };
  }, [initSession]);

  const runWorkflow = useCallback(async () => {
    if (!canRunBookingPreparation(phase, sessionReady, Boolean(request.trim()))) return;
    if (prepareInFlight.current) return;
    prepareInFlight.current = true;
    setLoading(true);
    setError(null);
    setResult(null);
    setConfirmResult(null);
    try {
      const res = await fetch("/api/workflows/booking/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerRequest: request }),
      });
      const data = (await res.json()) as PrepareResponse & { message?: string; error?: string };
      if (!res.ok) {
        if (data.code === "ACTIVE_WORKFLOW_EXISTS") {
          throw new Error(data.message ?? "An active workflow already exists for this demo session.");
        }
        throw new Error(data.message ?? data.error ?? "Workflow failed");
      }
      setResult(data);
      setRunId(data.runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Workflow failed");
    } finally {
      setLoading(false);
      prepareInFlight.current = false;
    }
  }, [phase, request, sessionReady]);

  const submitClarification = useCallback(async () => {
    if (!runId || !clarification.trim() || loading || phase !== "awaiting_clarification") return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/workflows/${runId}/continue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clarificationResponse: clarification }),
      });
      const data = (await res.json()) as PrepareResponse & { message?: string };
      if (!res.ok) throw new Error(data.message ?? "Continue failed");
      setResult(data);
      setRunId(data.runId);
      setClarification("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Continue failed");
    } finally {
      setLoading(false);
    }
  }, [runId, clarification, loading, phase]);

  const confirmBooking = useCallback(
    async (decline?: boolean) => {
      if (!runId || confirming || phase !== "awaiting_confirmation") return;
      setConfirming(true);
      setError(null);
      try {
        const key = `confirm-${runId}`;
        const res = await fetch(`/api/workflows/${runId}/confirm`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerConfirmed: !decline,
            idempotencyKey: key,
            decline: Boolean(decline),
          }),
        });
        const data = (await res.json()) as ConfirmResponse;
        setConfirmResult(data);
        if (!res.ok) {
          setError(data.message ?? "Confirmation failed");
          return;
        }
        setResult((prev) =>
          prev
            ? {
                ...prev,
                status: decline ? "cancelled" : data.status ?? "completed",
              }
            : prev,
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Confirmation failed");
      } finally {
        setConfirming(false);
      }
    },
    [runId, confirming, phase],
  );

  const startNewBooking = useCallback(() => {
    setResult(null);
    setConfirmResult(null);
    setRunId(null);
    setClarification("");
    setError(null);
  }, []);

  const proposal = result?.proposal;
  const awaitingConfirmation = phase === "awaiting_confirmation";
  const booked = phase === "completed";

  const runDisabled = !canRunBookingPreparation(phase, sessionReady, Boolean(request.trim())) || loading;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {booting ? (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Initializing demo session…
          </span>
        ) : (
          <Badge variant="outline">Session ready</Badge>
        )}
        {result && (
          <Badge variant={result.simulated ? "secondary" : "default"}>
            {result.simulated ? "Mock execution" : "Live execution"}
          </Badge>
        )}
      </div>

      {(phase === "processing" || loading) && !showIntake && (
        <div className="rounded-md border border-primary/25 bg-card p-6 text-sm shadow-sm">
          <p className="flex items-center gap-2 font-medium">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
            Preparing your service proposal…
          </p>
          <p className="mt-2 text-muted-foreground">
            Checking customer details, service options, and technician availability.
          </p>
        </div>
      )}

      {showIntake && (
        <>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="customer-request">
              Customer request
            </label>
            <textarea
              id="customer-request"
              className="min-h-32 w-full rounded-md border border-border bg-background p-3 text-sm disabled:opacity-60"
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              disabled={formLocked || booting}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {DEMO_EXAMPLE_REQUESTS.map((ex) => (
              <Button
                key={ex.id}
                type="button"
                size="sm"
                variant="secondary"
                disabled={formLocked || booting}
                onClick={() => setRequest(ex.text)}
              >
                {ex.label}
              </Button>
            ))}
          </div>

          <Button type="button" onClick={() => void runWorkflow()} disabled={runDisabled}>
            {loading ? "Running workflow…" : "Run booking preparation"}
          </Button>
        </>
      )}

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {phase === "awaiting_clarification" && (
        <div className="space-y-2 rounded-md border p-4">
          <p className="text-sm font-medium">Clarification required</p>
          <p className="text-sm text-muted-foreground">{result?.clarificationQuestion}</p>
          <textarea
            className="min-h-20 w-full rounded-md border p-2 text-sm"
            value={clarification}
            onChange={(e) => setClarification(e.target.value)}
            placeholder="Provide missing details"
          />
          <Button type="button" size="sm" onClick={() => void submitClarification()} disabled={loading}>
            Submit clarification
          </Button>
        </div>
      )}

      {awaitingConfirmation && proposal && (
        <div className="space-y-3 rounded-md border p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">Service proposal</p>
            <Badge variant="secondary">Awaiting confirmation</Badge>
          </div>
          <dl className="grid gap-1 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Customer</dt>
              <dd>{proposal.customerName ?? proposal.customerId}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Service</dt>
              <dd>
                {proposal.serviceName ?? proposal.serviceCode} ({proposal.serviceCode})
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Price</dt>
              <dd>${((proposal.quotedPriceCents ?? 0) / 100).toFixed(2)} USD</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Technician</dt>
              <dd>{proposal.technicianName ?? proposal.technicianId}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Appointment ({CHICAGO_TZ})</dt>
              <dd>{formatChicago(proposal.slotStart)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Service address</dt>
              <dd>
                {proposal.address
                  ? `${proposal.address.line1}, ${proposal.address.city}, ${proposal.address.state} ${proposal.address.postalCode}`
                  : "—"}
              </dd>
            </div>
          </dl>
          {result?.supervisor?.decision && (
            <p className="text-xs text-muted-foreground">
              Supervisor validation: <strong>{result.supervisor.decision}</strong>
              {result.supervisor.summary ? ` — ${result.supervisor.summary}` : ""}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="button" onClick={() => void confirmBooking(false)} disabled={confirming}>
              {confirming ? "Booking in progress…" : "Confirm & Book"}
            </Button>
            <Button type="button" variant="outline" onClick={() => void confirmBooking(true)} disabled={confirming}>
              Decline
            </Button>
          </div>
        </div>
      )}

      {booked && proposal && (
        <div className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-primary">Booking confirmed</p>
            <Badge>Booked</Badge>
          </div>
          <p>{confirmResult?.message}</p>
          {confirmResult?.appointmentId && (
            <p className="text-xs text-muted-foreground">
              Appointment reference: <code>{confirmResult.appointmentId}</code>
            </p>
          )}
          <dl className="grid gap-1 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Customer</dt>
              <dd>{proposal.customerName ?? proposal.customerId}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Service</dt>
              <dd>{proposal.serviceName ?? proposal.serviceCode}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Service address</dt>
              <dd>
                {proposal.address
                  ? `${proposal.address.line1}, ${proposal.address.city}, ${proposal.address.state} ${proposal.address.postalCode}`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Appointment ({CHICAGO_TZ})</dt>
              <dd>{formatChicago(proposal.slotStart)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Technician</dt>
              <dd>{proposal.technicianName ?? proposal.technicianId}</dd>
            </div>
          </dl>
          {result?.supervisor?.decision && (
            <p className="text-xs text-muted-foreground">
              Supervisor validation: <strong>{result.supervisor.decision}</strong>
            </p>
          )}
          <Button type="button" variant="outline" onClick={startNewBooking}>
            New booking request
          </Button>
        </div>
      )}

      {phase === "declined" && (
        <div className="rounded-md border p-4 text-sm">
          <p className="text-muted-foreground">Proposal declined — no appointment created.</p>
          <Button type="button" className="mt-3" variant="outline" onClick={startNewBooking}>
            New booking request
          </Button>
        </div>
      )}

      {result?.customerFacingResponse &&
        phase !== "completed" &&
        phase !== "declined" &&
        phase !== "awaiting_confirmation" && (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-4 text-sm">
          <p className="font-medium">Customer-facing response</p>
          <p className="mt-2">{result.customerFacingResponse}</p>
        </div>
      )}

      {confirmResult && !confirmResult.ok && confirmResult.requiresReconfirmation && (
        <p className="text-destructive">
          {confirmResult.message} Start a new booking request for a revised proposal.
        </p>
      )}

      {runId && (
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span>
            Workflow run ID: <code>{runId}</code>
          </span>
          <Link href="/mission-control" className="text-primary underline">
            Mission Control
          </Link>
          <Link href="/dispatch" className="text-primary underline">
            Dispatch Board
          </Link>
        </div>
      )}
    </div>
  );
}