"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CustomerAppointmentDetail } from "@/lib/customer/customer-appointments";
import { CUSTOMER_APPOINTMENT_TIMEZONE } from "@/lib/customer/customer-appointments";
import { ensureDemoSessionInitialized } from "@/lib/customer/demo-session-bootstrap";
import { formatChicagoDateTime } from "@/lib/format/datetime";

export function CustomerAppointmentDetailClient({ appointmentId }: { appointmentId: string }) {
  const [appointment, setAppointment] = useState<CustomerAppointmentDetail | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "not_found">("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const sessionBoot = await ensureDemoSessionInitialized();
      if (!sessionBoot.ok) {
        throw new Error(sessionBoot.message ?? "Could not prepare workspace");
      }

      const res = await fetch(`/api/customer/appointments/${appointmentId}`, { cache: "no-store" });
      const body = (await res.json()) as {
        appointment?: CustomerAppointmentDetail;
        message?: string;
        error?: string;
      };

      if (res.status === 404) {
        setAppointment(null);
        setStatus("not_found");
        return;
      }
      if (!res.ok) {
        throw new Error(body.message ?? "Could not load appointment");
      }
      setAppointment(body.appointment ?? null);
      setStatus("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load appointment");
      setStatus("error");
    }
  }, [appointmentId]);

  useEffect(() => {
    let stale = false;
    queueMicrotask(() => {
      if (!stale) void load();
    });
    return () => {
      stale = true;
    };
  }, [load]);

  if (status === "loading") {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
          Loading appointment…
        </CardContent>
      </Card>
    );
  }

  if (status === "error") {
    return (
      <Card className="border-destructive/40">
        <CardContent className="space-y-3 py-6 text-sm">
          <p className="font-medium text-destructive">Could not load appointment</p>
          <p className="text-muted-foreground">{error}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (status === "not_found" || !appointment) {
    return (
      <Card>
        <CardContent className="space-y-3 py-8 text-center text-sm">
          <p className="font-medium">Appointment not found</p>
          <p className="text-muted-foreground">
            This visit is not on file for your selected demo profile, or the reference is invalid.
          </p>
          <Link href="/customer/appointments" className={cn(buttonVariants({ variant: "outline" }))}>
            <ArrowLeft className="size-4" data-icon="inline-start" />
            Back to My Appointments
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        href="/customer/appointments"
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}
      >
        <ArrowLeft className="size-4" data-icon="inline-start" />
        My Appointments
      </Link>

      <Card>
        <CardHeader className="gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-xl">{appointment.serviceName}</CardTitle>
            <CardDescription>{appointment.serviceCode}</CardDescription>
          </div>
          <Badge variant="outline" className="capitalize">
            {appointment.status.replace(/_/g, " ")}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-6 text-sm">
          {appointment.needsAttention && appointment.attentionMessage && (
            <p className="rounded-md border border-amber-300/80 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {appointment.attentionMessage}
            </p>
          )}
          <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">{appointment.statusSummary}</p>

          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">When ({CUSTOMER_APPOINTMENT_TIMEZONE})</dt>
              <dd className="font-medium">
                {formatChicagoDateTime(appointment.scheduledStart)}
                {appointment.durationMinutes > 0 ? ` · ${appointment.durationMinutes} minutes` : ""}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">End</dt>
              <dd>{formatChicagoDateTime(appointment.scheduledEnd)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Technician</dt>
              <dd className="font-medium">{appointment.technicianName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Scheduled price</dt>
              <dd className="font-medium">{appointment.priceLabel}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Service address</dt>
              <dd>{appointment.addressLabel}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Appointment reference</dt>
              <dd>
                <code className="rounded bg-muted px-1 text-xs">{appointment.reference}</code>
              </dd>
            </div>
          </dl>

          <p className="text-xs text-muted-foreground">
            Last updated in our records: {formatChicagoDateTime(appointment.updatedAt)}. Operational recovery or
            dispatch changes update this record — use Refresh on the list to see the latest technician and time.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}