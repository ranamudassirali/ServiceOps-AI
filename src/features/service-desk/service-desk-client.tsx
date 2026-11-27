"use client";

import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DEMO_EXAMPLE_REQUESTS } from "@/lib/workflows/demo-scenarios";

type PrepareResponse = {
  runId: string;
  status: string;
  executionMode: string;
  simulated?: boolean;
  customerFacingResponse?: string;
  clarificationQuestion?: string;
  proposal?: unknown;
  escalated?: boolean;
};

export function ServiceDeskClient() {
  const [request, setRequest] = useState(DEMO_EXAMPLE_REQUESTS[0]!.text);
  const [sessionReady, setSessionReady] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [result, setResult] = useState<PrepareResponse | null>(null);
  const [loading, setLoading] = useState(false);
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

      {result?.customerFacingResponse && (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-4 text-sm">
          <p className="font-medium">Customer-facing response</p>
          <p className="mt-2">{result.customerFacingResponse}</p>
          {result.status === "awaiting_confirmation" && (
            <p className="mt-2 text-muted-foreground">Status: proposal awaiting confirmation — not booked yet.</p>
          )}
        </div>
      )}

      {runId && (
        <p className="text-xs text-muted-foreground">
          Workflow run ID: <code>{runId}</code> — view Mission Control for evidence.
        </p>
      )}
    </div>
  );
}