"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Loader2,
  MessageSquareText,
  ThermometerSun,
  Wind,
} from "lucide-react";

import {
  canSubmitNewRequest,
  deriveBookingUiPhase,
  isBookingFormLocked,
  type BookingUiPhase,
} from "@/lib/booking-ui/lifecycle";
import { Button, buttonVariants } from "@/components/ui/button";
import { ensureDemoSessionInitialized } from "@/lib/customer/demo-session-bootstrap";
import {
  demoSessionBootstrapFailureMessage,
  formatDemoRetryCountdown,
  remainingDemoSessionCooldownSeconds,
} from "@/lib/customer/demo-session-boot-feedback";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DemoCustomerProfile } from "@/lib/security/demo-customer-identity";

type CatalogService = {
  code: string;
  name: string;
  description: string | null;
  basePriceCents: number;
  requiresEstimate: boolean;
};

type Proposal = {
  serviceCode?: string;
  serviceName?: string;
  quotedPriceCents?: number;
  technicianName?: string;
  slotStart?: string;
  slotEnd?: string;
  address?: { line1: string; city: string; state: string; postalCode: string };
  booked?: boolean;
  appointmentId?: string;
};

type PrepareResponse = {
  runId: string;
  status: string;
  customerFacingResponse?: string;
  clarificationQuestion?: string;
  proposal?: Proposal;
  escalated?: boolean;
  simulated?: boolean;
  message?: string;
  code?: string;
  businessError?: {
    code: string;
    message: string;
    existingAppointmentId?: string;
  };
};

type ConfirmResponse = {
  ok: boolean;
  status?: string;
  appointmentId?: string;
  message?: string;
  requiresReconfirmation?: boolean;
};

const CHICAGO_TZ = "America/Chicago";

function formatChicago(iso?: string): string {
  if (!iso) return "To be scheduled";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: CHICAGO_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatUsd(cents?: number, requiresEstimate?: boolean): string {
  if (requiresEstimate) return "Estimate required";
  if (cents == null) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}

const SERVICE_ICONS: Record<string, typeof ThermometerSun> = {
  AC_DIAG: ThermometerSun,
  AC_PM: Wind,
  HEAT_DIAG: ThermometerSun,
};

function progressLabelForPhase(phase: BookingUiPhase): string | null {
  switch (phase) {
    case "processing":
      return "Processing your request…";
    case "awaiting_clarification":
      return "We need a few more details";
    case "awaiting_confirmation":
      return "Proposal ready — review and confirm";
    case "completed":
      return "Appointment confirmed";
    case "escalated":
      return "Safety escalation — please call our demo line";
    case "declined":
      return "Request declined — you can submit a new request";
    case "failed":
      return "We could not complete this request";
    default:
      return null;
  }
}

export function CustomerPortalClient() {
  const [catalog, setCatalog] = useState<CatalogService[]>([]);
  const [customers, setCustomers] = useState<DemoCustomerProfile[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<DemoCustomerProfile | null>(null);
  const [request, setRequest] = useState("");
  const [runId, setRunId] = useState<string | null>(null);
  const [result, setResult] = useState<PrepareResponse | null>(null);
  const [confirmResult, setConfirmResult] = useState<ConfirmResponse | null>(null);
  const [clarification, setClarification] = useState("");
  const [bootStatus, setBootStatus] = useState<"loading" | "ready" | "error">("loading");
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootRetryAfterSeconds, setBootRetryAfterSeconds] = useState<number | null>(null);
  const [bootCooldownLeft, setBootCooldownLeft] = useState<number | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [identitySaving, setIdentitySaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedServiceCode, setSelectedServiceCode] = useState<string | null>(null);
  const selectGeneration = useRef(0);

  const phase = deriveBookingUiPhase(result, confirmResult, actionBusy);
  const formLocked = isBookingFormLocked(phase);
  const showIntakeForm = phase === "idle" || phase === "declined" || phase === "failed";
  const proposal = result?.proposal;
  const appointmentId = confirmResult?.appointmentId ?? proposal?.appointmentId;

  const restorePortalWorkflow = useCallback(async () => {
    const activeRes = await fetch("/api/customer/workflows/active");
    if (!activeRes.ok) return;
    const active = (await activeRes.json()) as {
      workflow: (PrepareResponse & { appointmentId?: string }) | null;
    };
    if (!active.workflow) return;

    const w = active.workflow;
    setRunId(w.runId);
    setResult({
      runId: w.runId,
      status: w.status,
      customerFacingResponse: w.customerFacingResponse,
      clarificationQuestion: w.clarificationQuestion,
      proposal: w.proposal,
      escalated: w.escalated,
      simulated: w.simulated,
    });

    if (w.status === "completed" || w.proposal?.booked) {
      setConfirmResult({
        ok: true,
        status: "completed",
        appointmentId: w.appointmentId,
        message: "Appointment booked successfully.",
      });
    }
  }, []);

  const bootWorkspace = useCallback(async (isStale: () => boolean) => {
    setBootStatus("loading");
    setBootError(null);
    try {
      const sessionBoot = await ensureDemoSessionInitialized();
      if (!sessionBoot.ok) {
        const msg = demoSessionBootstrapFailureMessage(sessionBoot) ?? "Could not start demo session";
        if (isStale()) return;
        setBootError(msg);
        setBootRetryAfterSeconds(sessionBoot.retryAfterSeconds ?? null);
        const cooldownSec =
          sessionBoot.retryAfterSeconds ??
          (remainingDemoSessionCooldownSeconds() > 0 ? remainingDemoSessionCooldownSeconds() : null);
        setBootCooldownLeft(cooldownSec);
        setBootStatus("error");
        return;
      }

      const [catRes, custRes, identityRes] = await Promise.all([
        fetch("/api/customer/catalog"),
        fetch("/api/customer/demo-customers"),
        fetch("/api/customer/demo-identity"),
      ]);
      const cat = (await catRes.json()) as { services?: CatalogService[]; message?: string };
      const cust = (await custRes.json()) as { customers?: DemoCustomerProfile[]; message?: string };
      const identity = (await identityRes.json()) as { customer?: DemoCustomerProfile | null };

      if (isStale()) return;

      if (!catRes.ok) throw new Error(cat.message ?? "Could not load service catalogue");
      if (!custRes.ok) throw new Error(cust.message ?? "Could not load demo customer profiles");

      setCatalog(cat.services ?? []);
      setCustomers(cust.customers ?? []);
      if (identity.customer) {
        setSelectedCustomer(identity.customer);
        await restorePortalWorkflow();
      }
      if (isStale()) return;
      setBootStatus("ready");
    } catch (e) {
      if (isStale()) return;
      setBootError(e instanceof Error ? e.message : "Could not start demo session");
      setBootStatus("error");
    }
  }, [restorePortalWorkflow]);

  useEffect(() => {
    let stale = false;
    queueMicrotask(() => {
      if (!stale) void bootWorkspace(() => stale);
    });
    return () => {
      stale = true;
    };
  }, [bootWorkspace]);

  useEffect(() => {
    if (bootStatus !== "error" || bootCooldownLeft == null || bootCooldownLeft <= 0) return;
    const tick = window.setInterval(() => {
      const left = remainingDemoSessionCooldownSeconds();
      setBootCooldownLeft(left > 0 ? left : null);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [bootStatus, bootCooldownLeft]);

  const retryBoot = useCallback(() => {
    if (bootCooldownLeft != null && bootCooldownLeft > 0) return;
    void bootWorkspace(() => false);
  }, [bootWorkspace, bootCooldownLeft]);

  const selectCustomer = useCallback(async (customer: DemoCustomerProfile) => {
    const gen = ++selectGeneration.current;
    setIdentitySaving(true);
    setError(null);
    try {
      const res = await fetch("/api/customer/demo-identity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: customer.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Could not select demo profile");
      if (gen !== selectGeneration.current) return;
      setSelectedCustomer(data.customer ?? customer);
      await restorePortalWorkflow();
    } catch (e) {
      if (gen !== selectGeneration.current) return;
      setError(e instanceof Error ? e.message : "Could not select demo profile");
    } finally {
      if (gen === selectGeneration.current) setIdentitySaving(false);
    }
  }, [restorePortalWorkflow]);

  const appendServiceShortcut = useCallback((service: CatalogService) => {
    if (formLocked) return;
    const price = service.requiresEstimate
      ? "I understand pricing requires an estimate."
      : `Typical service price in our catalogue is ${formatUsd(service.basePriceCents)}.`;
    const line = `I'd like to schedule ${service.name} (${service.code}). ${price} Please find an available appointment that works for my address.`;
    setSelectedServiceCode(service.code);
    setRequest((prev) => (prev.trim() ? `${prev.trim()}\n\n${line}` : line));
  }, [formLocked]);

  const runWorkflow = useCallback(async () => {
    if (!canSubmitNewRequest(phase, Boolean(selectedCustomer), Boolean(request.trim()))) return;
    setActionBusy(true);
    setError(null);
    setResult(null);
    setConfirmResult(null);
    try {
      const res = await fetch("/api/customer/workflows/booking/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerRequest: request,
          serviceCode: selectedServiceCode ?? undefined,
        }),
      });
      const data = (await res.json()) as PrepareResponse;
      if (!res.ok) {
        if (data.code === "ACTIVE_WORKFLOW_EXISTS") {
          throw new Error(
            "A booking request is already in progress in this demo session. Finish or decline it in the customer portal or Operations Console, then try again.",
          );
        }
        throw new Error(data.message ?? "We could not process your request");
      }
      setResult(data);
      setRunId(data.runId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not process your request");
    } finally {
      setActionBusy(false);
    }
  }, [phase, request, selectedCustomer]);

  const submitClarification = useCallback(async () => {
    if (!runId || !clarification.trim() || actionBusy || phase !== "awaiting_clarification") return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/customer/workflows/${runId}/continue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clarificationResponse: clarification }),
      });
      const data = (await res.json()) as PrepareResponse;
      if (!res.ok) throw new Error(data.message ?? "Could not send clarification");
      setResult(data);
      setClarification("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send clarification");
    } finally {
      setActionBusy(false);
    }
  }, [runId, clarification, actionBusy, phase]);

  const confirmBooking = useCallback(
    async (decline?: boolean) => {
      if (!runId || confirming || phase !== "awaiting_confirmation") return;
      setConfirming(true);
      setError(null);
      try {
        const key = `customer-confirm-${runId}`;
        const res = await fetch(`/api/customer/workflows/${runId}/confirm`, {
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
                proposal: prev.proposal ? { ...prev.proposal, booked: !decline } : prev.proposal,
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

  const bookAnotherService = useCallback(() => {
    setRequest("");
    setResult(null);
    setConfirmResult(null);
    setRunId(null);
    setClarification("");
    setError(null);
    setSelectedServiceCode(null);
  }, []);

  const submitDisabled =
    bootStatus !== "ready" ||
    identitySaving ||
    actionBusy ||
    !canSubmitNewRequest(phase, Boolean(selectedCustomer), Boolean(request.trim()));

  const progressLabel = useMemo(() => progressLabelForPhase(phase), [phase]);
  const featuredCustomers = customers.slice(0, 8);

  return (
    <div className="space-y-8">
      <section className="space-y-2 text-center sm:text-left">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Book a service visit</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Tell us what&apos;s going on with your heating or cooling system. Our booking assistant checks real catalogue
          pricing, technician skills, and open slots — then asks you to confirm before anything is scheduled.
        </p>
      </section>

      {bootStatus === "loading" && (
        <Card>
          <CardContent className="flex items-center gap-3 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
            Preparing your demo workspace…
          </CardContent>
        </Card>
      )}

      {bootStatus === "error" && (
        <Card className="border-destructive/40">
          <CardContent className="space-y-3 py-6 text-sm">
            <p className="font-medium text-destructive">Could not prepare your demo workspace</p>
            <p className="text-muted-foreground">{bootError ?? "Unknown error"}</p>
            {bootCooldownLeft != null && bootCooldownLeft > 0 && (
              <p className="text-xs text-muted-foreground">
                Try again in {formatDemoRetryCountdown(bootCooldownLeft)}
                {bootRetryAfterSeconds ? ` (server interval ${formatDemoRetryCountdown(bootRetryAfterSeconds)})` : ""}.
              </p>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={retryBoot}
              disabled={bootCooldownLeft != null && bootCooldownLeft > 0}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {showIntakeForm && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">1 · Choose a demo customer profile</CardTitle>
              <CardDescription>
                Not a login — pick a synthetic household so we can attach your address and contact info to the booking.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {featuredCustomers.map((c) => (
                  <Button
                    key={c.id}
                    type="button"
                    size="sm"
                    variant={selectedCustomer?.id === c.id ? "default" : "outline"}
                    onClick={() => void selectCustomer(c)}
                    disabled={bootStatus !== "ready" || identitySaving || formLocked}
                  >
                    {c.fullName}
                  </Button>
                ))}
              </div>
              {customers.length > featuredCustomers.length && (
                <label className="block text-xs text-muted-foreground">
                  More demo customers
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    value={selectedCustomer?.id ?? ""}
                    disabled={formLocked || identitySaving}
                    onChange={(e) => {
                      const row = customers.find((c) => c.id === e.target.value);
                      if (row) void selectCustomer(row);
                    }}
                  >
                    <option value="">Select…</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} — {c.email}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {identitySaving && (
                <p className="text-xs text-muted-foreground">Saving demo profile selection…</p>
              )}
              {selectedCustomer && (
                <div className="rounded-md border border-primary/25 bg-primary/5 p-3 text-sm">
                  <p className="font-medium">{selectedCustomer.fullName}</p>
                  <p className="text-muted-foreground">{selectedCustomer.email}</p>
                  <p className="text-muted-foreground">
                    {selectedCustomer.address.line1}, {selectedCustomer.address.city},{" "}
                    {selectedCustomer.address.state} {selectedCustomer.address.postalCode}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">2 · What do you need?</CardTitle>
              <CardDescription>Popular services from our live demo catalogue</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {catalog
                  .filter((s) => !s.requiresEstimate && s.basePriceCents > 0)
                  .slice(0, 6)
                  .map((service) => {
                    const Icon = SERVICE_ICONS[service.code] ?? ThermometerSun;
                    return (
                      <button
                        key={service.code}
                        type="button"
                        disabled={formLocked || bootStatus !== "ready"}
                        onClick={() => appendServiceShortcut(service)}
                        className="flex items-start gap-3 rounded-lg border border-border bg-card p-3 text-left text-sm transition hover:border-primary/40 hover:bg-muted/40 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                        <span>
                          <span className="font-medium">{service.name}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            From {formatUsd(service.basePriceCents)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
              </div>

              <label className="block space-y-2">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <MessageSquareText className="size-4 text-primary" aria-hidden />
                  Describe your request
                </span>
                <textarea
                  className="min-h-28 w-full rounded-md border border-border bg-background p-3 text-sm disabled:opacity-60"
                  placeholder="Example: Our upstairs AC isn't cooling well. We'd like a diagnostic visit next week in the morning."
                  value={request}
                  disabled={formLocked || bootStatus !== "ready"}
                  onChange={(e) => setRequest(e.target.value)}
                />
              </label>

              <Button type="button" className="w-full sm:w-auto" onClick={() => void runWorkflow()} disabled={submitDisabled}>
                {actionBusy ? (
                  <>
                    <Loader2 className="size-4 animate-spin" data-icon="inline-start" />
                    Processing request…
                  </>
                ) : (
                  "Submit request"
                )}
              </Button>
            </CardContent>
          </Card>
        </>
      )}

      {phase === "processing" && (
        <Card className="border-primary/20">
          <CardContent className="flex items-center gap-3 py-4 text-sm">
            <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
            <span>Preparing your service proposal… Checking catalogue, address, and open technician slots.</span>
          </CardContent>
        </Card>
      )}

      {progressLabel && phase !== "processing" && (
        <Card className="border-primary/20">
          <CardContent className="flex items-center gap-3 py-4 text-sm">
            {actionBusy ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
            ) : (
              <CalendarClock className="size-4 shrink-0 text-primary" aria-hidden />
            )}
            <span>{progressLabel}</span>
            {result?.simulated && (
              <Badge variant="secondary" className="ml-auto">
                Demo mode
              </Badge>
            )}
          </CardContent>
        </Card>
      )}

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {phase === "awaiting_clarification" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">A quick question</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">{result?.clarificationQuestion}</p>
            <textarea
              className="min-h-20 w-full rounded-md border border-border p-3 text-sm"
              value={clarification}
              onChange={(e) => setClarification(e.target.value)}
            />
            <Button type="button" size="sm" onClick={() => void submitClarification()} disabled={actionBusy}>
              {actionBusy ? "Sending…" : "Continue"}
            </Button>
          </CardContent>
        </Card>
      )}

      {phase === "escalated" && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="space-y-3 py-4 text-sm">
            <p className="font-medium text-destructive">Urgent safety concern detected</p>
            <p className="text-muted-foreground">
              {result?.customerFacingResponse ??
                "For suspected gas leaks or other hazards, leave the area and contact emergency services — this demo cannot dispatch emergency crews."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={bookAnotherService}>
              Return to booking form
            </Button>
          </CardContent>
        </Card>
      )}

      {phase === "awaiting_confirmation" && proposal && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your service proposal</CardTitle>
            <CardDescription>Times shown in {CHICAGO_TZ}. Confirm to schedule your visit.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Service</dt>
                <dd className="font-medium">{proposal.serviceName ?? proposal.serviceCode}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Quoted price</dt>
                <dd className="font-medium">{formatUsd(proposal.quotedPriceCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Technician</dt>
                <dd>{proposal.technicianName ?? "Assigning…"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Appointment</dt>
                <dd>{formatChicago(proposal.slotStart)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Service address</dt>
                <dd>
                  {proposal.address
                    ? `${proposal.address.line1}, ${proposal.address.city}, ${proposal.address.state} ${proposal.address.postalCode}`
                    : selectedCustomer
                      ? `${selectedCustomer.address.line1}, ${selectedCustomer.address.city}, ${selectedCustomer.address.state} ${selectedCustomer.address.postalCode}`
                      : "—"}
                </dd>
              </div>
            </dl>

            {result?.customerFacingResponse && (
              <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">{result.customerFacingResponse}</p>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="button" onClick={() => void confirmBooking(false)} disabled={confirming}>
                {confirming ? "Booking…" : "Confirm appointment"}
              </Button>
              <Button type="button" variant="outline" onClick={() => void confirmBooking(true)} disabled={confirming}>
                Decline
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {phase === "completed" && proposal && (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle className="text-base">Appointment confirmed</CardTitle>
            <CardDescription>Your visit is on the schedule.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="flex items-center gap-2 font-medium text-primary">
              <CheckCircle2 className="size-5" aria-hidden />
              {confirmResult?.message ?? "Appointment booked successfully."}
            </p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Service</dt>
                <dd className="font-medium">{proposal.serviceName ?? proposal.serviceCode}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Price</dt>
                <dd className="font-medium">{formatUsd(proposal.quotedPriceCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Technician</dt>
                <dd>{proposal.technicianName ?? "—"}</dd>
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
                    : selectedCustomer
                      ? `${selectedCustomer.address.line1}, ${selectedCustomer.address.city}, ${selectedCustomer.address.state} ${selectedCustomer.address.postalCode}`
                      : "—"}
                </dd>
              </div>
            </dl>
            {appointmentId && (
              <p className="text-xs text-muted-foreground">
                Reference: <code className="rounded bg-muted px-1">{appointmentId}</code>
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={bookAnotherService}>
                Book another service
              </Button>
              <Link
                href="/customer/appointments"
                className={cn(buttonVariants({ variant: "outline" }))}
              >
                View my appointments
              </Link>
            </div>
            <p className="text-xs text-muted-foreground">
              Demo note for judges: this appointment also appears on the internal Dispatch Board in the same demo
              session.
            </p>
          </CardContent>
        </Card>
      )}

      {phase === "declined" && (
        <Card>
          <CardContent className="space-y-3 py-6 text-sm">
            <p className="text-muted-foreground">You declined this proposal. No appointment was created.</p>
            <Button type="button" variant="outline" onClick={bookAnotherService}>
              Book another service
            </Button>
          </CardContent>
        </Card>
      )}

      {phase === "failed" && (
        <Card className="border-destructive/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-base text-destructive">We could not complete this request</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {result?.businessError?.message ??
                result?.customerFacingResponse ??
                "Please adjust your request and try again."}
            </p>
            {result?.businessError?.code === "DUPLICATE_CUSTOMER_APPOINTMENT" &&
              result.businessError.existingAppointmentId && (
                <Link
                  href={`/customer/appointments/${result.businessError.existingAppointmentId}`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  View existing appointment
                </Link>
              )}
            <Button type="button" variant="outline" onClick={bookAnotherService}>
              Book another service
            </Button>
          </CardContent>
        </Card>
      )}

      {confirmResult && !confirmResult.ok && confirmResult.requiresReconfirmation && (
        <p className="text-sm text-destructive" role="alert">
          {confirmResult.message} Use Book another service after availability changes.
        </p>
      )}
    </div>
  );
}