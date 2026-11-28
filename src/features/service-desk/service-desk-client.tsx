"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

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
  const [runId, setRunId] = useState<string | null>(null);
  const [result, setResult] = useState<PrepareResponse | null>(null);
  const [confirmResult, setConfirmResult] = useState<ConfirmResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clarification, setClarification] = useState("");

  const initSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/demo/session", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Session init failed");
      setSessionReady(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Session init failed");
    } finally {
      setLoading(false);
    }
  }, []);

  const runWorkflow = useCallback(async () => {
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
      if (!res.ok) throw new Error(data.message ?? data.error ?? "Workflow failed");
      setResult(data);
      setRunId(data.runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Workflow failed");
    } finally {
      setLoading(false);
    }
  }, [request]);

  const submitClarification = useCallback(async () => {
    if (!runId || !clarification.trim()) return;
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
  }, [runId, clarification]);

  const confirmBooking = useCallback(
    async (decline?: boolean) => {
      if (!runId) return;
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
        setResult((prev) => (prev ? { ...prev, status: data.status ?? "completed" } : prev));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Confirmation failed");
      } finally {
        setConfirming(false);
      }
    },
    [runId],
  );

  const proposal = result?.proposal;
  const awaitingConfirmation = result?.status === "awaiting_confirmation" && !confirmResult?.ok;
  const booked = confirmResult?.ok || proposal?.booked;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={initSession} disabled={loading}>
          Initialize demo session
        </Button>
        {sessionReady && <Badge variant="outline">Session ready</Badge>}
        {result && (
          <Badge variant={result.simulated ? "secondary" : "default"}>
            {result.simulated ? "Mock execution" : "Live execution"}
          </Badge>
        )}
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium" htmlFor="customer-request">
          Customer request
        </label>
        <textarea
          id="customer-request"
          className="min-h-32 w-full rounded-md border border-border bg-background p-3 text-sm"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {DEMO_EXAMPLE_REQUESTS.map((ex) => (
          <Button
            key={ex.id}
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setRequest(ex.text)}
          >
            {ex.label}
          </Button>
        ))}
      </div>

      <Button type="button" onClick={runWorkflow} disabled={loading || !sessionReady}>
        {loading ? "Running workflow…" : "Run booking preparation"}
      </Button>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {result?.status === "awaiting_clarification" && (
        <div className="space-y-2 rounded-md border p-4">
          <p className="text-sm font-medium">Clarification required</p>
          <p className="text-sm text-muted-foreground">{result.clarificationQuestion}</p>
          <textarea
            className="min-h-20 w-full rounded-md border p-2 text-sm"
            value={clarification}
            onChange={(e) => setClarification(e.target.value)}
            placeholder="Provide missing details"
          />
          <Button type="button" size="sm" onClick={submitClarification} disabled={loading}>
            Submit clarification
          </Button>
        </div>
      )}

      {proposal && (
        <div className="space-y-3 rounded-md border p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">Service proposal</p>
            {booked ? (
              <Badge>Booked</Badge>
            ) : (
              <Badge variant="secondary">Not booked — awaiting your confirmation</Badge>
            )}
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
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Appointment ({CHICAGO_TZ})</dt>
              <dd>{formatChicago(proposal.slotStart)}</dd>
            </div>
          </dl>
          {result?.supervisor?.decision && (
            <p className="text-xs text-muted-foreground">
              Supervisor validation: <strong>{result.supervisor.decision}</strong>
              {result.supervisor.summary ? ` — ${result.supervisor.summary}` : ""}
            </p>
          )}

          {awaitingConfirmation && (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="button" onClick={() => confirmBooking(false)} disabled={confirming}>
                {confirming ? "Booking in progress…" : "Confirm & Book"}
              </Button>
              <Button type="button" variant="outline" onClick={() => confirmBooking(true)} disabled={confirming}>
                Decline
              </Button>
            </div>
          )}

          {confirmResult?.ok && (
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3">
              <p className="font-medium text-primary">Booking confirmed</p>
              <p className="mt-1">{confirmResult.message}</p>
              {confirmResult.appointmentId && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Appointment reference: <code>{confirmResult.appointmentId}</code>
                </p>
              )}
            </div>
          )}

          {confirmResult && !confirmResult.ok && confirmResult.requiresReconfirmation && (
            <p className="text-destructive">
              {confirmResult.message} Run booking preparation again for a revised proposal.
            </p>
          )}
        </div>
      )}

      {result?.customerFacingResponse && (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-4 text-sm">
          <p className="font-medium">Customer-facing response</p>
          <p className="mt-2">{result.customerFacingResponse}</p>
        </div>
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