"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  ChevronRight,
  Loader2,
  MapPin,
  RefreshCw,
  User,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CustomerAppointmentFilter, CustomerAppointmentListItem } from "@/lib/customer/customer-appointments";
import { CUSTOMER_APPOINTMENT_TIMEZONE } from "@/lib/customer/customer-appointments";
import { ensureDemoSessionInitialized } from "@/lib/customer/demo-session-bootstrap";
import { demoSessionBootstrapFailureMessage } from "@/lib/customer/demo-session-boot-feedback";
import { formatChicagoDate, formatChicagoDateTime } from "@/lib/format/datetime";
import type { DemoCustomerProfile } from "@/lib/security/demo-customer-identity";

type AppointmentsResponse = {
  filter: CustomerAppointmentFilter;
  counts: { upcoming: number; completed: number; cancelled: number };
  appointments: CustomerAppointmentListItem[];
  timezone: string;
  error?: string;
  message?: string;
};

function statusBadgeVariant(
  status: CustomerAppointmentListItem["status"],
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "completed":
      return "secondary";
    case "cancelled":
      return "destructive";
    case "in_progress":
      return "default";
    default:
      return "outline";
  }
}


function AppointmentCard({ item }: { item: CustomerAppointmentListItem }) {
  return (
    <Card className="transition hover:border-primary/30">
      <CardHeader className="gap-2 space-y-0 pb-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base">{item.serviceName}</CardTitle>
          <CardDescription className="mt-1">{item.serviceCode}</CardDescription>
        </div>
        <Badge variant={statusBadgeVariant(item.status)}>{item.statusLabel}</Badge>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid gap-2 sm:grid-cols-2">
          <p className="flex items-start gap-2 text-muted-foreground">
            <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <span className="block font-medium text-foreground">
                {formatChicagoDate(item.scheduledStart)}
              </span>
              <span>
                {formatChicagoDateTime(item.scheduledStart)}
                {item.durationMinutes > 0 ? ` · ${item.durationMinutes} min` : ""}
              </span>
              <span className="block text-xs">{CUSTOMER_APPOINTMENT_TIMEZONE}</span>
            </span>
          </p>
          <p className="flex items-start gap-2 text-muted-foreground">
            <User className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <span className="block text-xs">Technician</span>
              <span className="font-medium text-foreground">{item.technicianName}</span>
            </span>
          </p>
          <p className="flex items-start gap-2 text-muted-foreground sm:col-span-2">
            <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{item.addressLabel}</span>
          </p>
          <p className="flex items-start gap-2 text-muted-foreground">
            <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              <span className="block text-xs">Scheduled price</span>
              <span className="font-medium text-foreground">{item.priceLabel}</span>
            </span>
          </p>
        </div>
        {item.needsAttention && item.attentionMessage && (
          <p className="rounded-md border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            {item.attentionMessage}
          </p>
        )}
        {item.isPastScheduled && (
          <p className="text-xs text-amber-800">
            Scheduled date has passed — status is still &quot;{item.statusLabel}&quot;, not marked completed.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            Ref: <code className="rounded bg-muted px-1">{item.reference.slice(0, 8)}…</code>
          </p>
          <Link
            href={`/customer/appointments/${item.id}`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            View details
            <ChevronRight className="size-4" data-icon="inline-end" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

const FILTERS: { id: CustomerAppointmentFilter; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
  { id: "all", label: "All" },
];

export function CustomerAppointmentsClient() {
  const [filter, setFilter] = useState<CustomerAppointmentFilter>("upcoming");
  const [data, setData] = useState<AppointmentsResponse | null>(null);
  const [bootStatus, setBootStatus] = useState<"loading" | "ready" | "error">("loading");
  const [listStatus, setListStatus] = useState<"idle" | "loading" | "error">("idle");
  const [bootError, setBootError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [identity, setIdentity] = useState<DemoCustomerProfile | null>(null);
  const [customers, setCustomers] = useState<DemoCustomerProfile[]>([]);
  const [identitySaving, setIdentitySaving] = useState(false);
  const selectGeneration = useRef(0);

  const loadAppointments = useCallback(async (activeFilter: CustomerAppointmentFilter, isStale?: () => boolean) => {
    setListStatus("loading");
    setListError(null);
    try {
      const res = await fetch(`/api/customer/appointments?filter=${activeFilter}`, { cache: "no-store" });
      const body = (await res.json()) as AppointmentsResponse & { error?: string; message?: string };
      if (isStale?.()) return;
      if (!res.ok) {
        if (body.error === "NO_DEMO_IDENTITY") {
          setData(null);
          setListStatus("idle");
          return;
        }
        if (res.status === 429) {
          throw new Error(body.message ?? "Too many requests. Try again shortly.");
        }
        throw new Error(body.message ?? "Could not load appointments");
      }
      setData(body);
      setListStatus("idle");
    } catch (e) {
      if (isStale?.()) return;
      setListError(e instanceof Error ? e.message : "Could not load appointments");
      setListStatus("error");
    }
  }, []);

  const boot = useCallback(async (isStale: () => boolean) => {
    setBootStatus("loading");
    setBootError(null);
    try {
      const sessionBoot = await ensureDemoSessionInitialized();
      if (!sessionBoot.ok) {
        if (isStale()) return;
        setBootError(demoSessionBootstrapFailureMessage(sessionBoot) ?? "Could not prepare workspace");
        setBootStatus("error");
        return;
      }

      const [identityRes, custRes] = await Promise.all([
        fetch("/api/customer/demo-identity"),
        fetch("/api/customer/demo-customers"),
      ]);
      const identityBody = (await identityRes.json()) as { customer?: DemoCustomerProfile | null };
      const custBody = (await custRes.json()) as { customers?: DemoCustomerProfile[]; message?: string };

      if (isStale()) return;
      if (!custRes.ok) throw new Error(custBody.message ?? "Could not load demo profiles");

      setCustomers(custBody.customers ?? []);
      setIdentity(identityBody.customer ?? null);

      if (identityBody.customer) {
        await loadAppointments(filter, isStale);
      } else {
        setData(null);
        setListStatus("idle");
      }

      if (isStale()) return;
      setBootStatus("ready");
    } catch (e) {
      if (isStale()) return;
      setBootError(e instanceof Error ? e.message : "Could not prepare workspace");
      setBootStatus("error");
    }
  }, [filter, loadAppointments]);

  useEffect(() => {
    let stale = false;
    queueMicrotask(() => {
      if (!stale) void boot(() => stale);
    });
    return () => {
      stale = true;
    };
  }, [boot]);

  const identityId = identity?.id;
  useEffect(() => {
    if (bootStatus !== "ready" || !identityId) return;
    let stale = false;
    queueMicrotask(() => {
      if (!stale) void loadAppointments(filter, () => stale);
    });
    return () => {
      stale = true;
    };
  }, [filter, identityId, bootStatus, loadAppointments]);

  const selectCustomer = useCallback(
    async (customer: DemoCustomerProfile) => {
      const gen = ++selectGeneration.current;
      setIdentitySaving(true);
      setListError(null);
      setData(null);
      try {
        const res = await fetch("/api/customer/demo-identity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customerId: customer.id }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.message ?? "Could not select demo profile");
        if (gen !== selectGeneration.current) return;
        setIdentity(body.customer ?? customer);
        await loadAppointments(filter, () => gen !== selectGeneration.current);
      } catch (e) {
        if (gen !== selectGeneration.current) return;
        setListError(e instanceof Error ? e.message : "Could not select demo profile");
      } finally {
        if (gen === selectGeneration.current) setIdentitySaving(false);
      }
    },
    [filter, loadAppointments],
  );

  const refresh = () => {
    if (identity) void loadAppointments(filter);
  };

  return (
    <div className="space-y-8">
      <section className="space-y-2 text-center sm:text-left">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">My appointments</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Visits tied to your selected demo household in this session — including bookings from the customer portal,
          Operations Service Desk, and schedule updates after recovery approvals.
        </p>
      </section>

      {bootStatus === "loading" && (
        <Card>
          <CardContent className="flex items-center gap-3 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
            Loading your demo workspace…
          </CardContent>
        </Card>
      )}

      {bootStatus === "error" && (
        <Card className="border-destructive/40">
          <CardContent className="space-y-3 py-6 text-sm">
            <p className="font-medium text-destructive">Could not load appointments</p>
            <p className="text-muted-foreground">{bootError}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void boot(() => false)}>
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {bootStatus === "ready" && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Demo customer profile</CardTitle>
              <CardDescription>
                Not a login — synthetic identity for this demo session only. Switching profiles reloads appointments.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!identity && (
                <p className="text-sm text-muted-foreground">
                  Select a demo profile to see appointments, or choose one while{" "}
                  <Link href="/customer" className="text-primary hover:underline">
                    booking a service
                  </Link>
                  .
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {customers.slice(0, 8).map((c) => (
                  <Button
                    key={c.id}
                    type="button"
                    size="sm"
                    variant={identity?.id === c.id ? "default" : "outline"}
                    disabled={identitySaving}
                    onClick={() => void selectCustomer(c)}
                  >
                    {c.fullName}
                  </Button>
                ))}
              </div>
              {identity && (
                <p className="text-sm text-muted-foreground">
                  Viewing appointments for <strong className="text-foreground">{identity.fullName}</strong>
                </p>
              )}
            </CardContent>
          </Card>

          {identity && (
            <>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="grid grid-cols-3 gap-2 text-center sm:max-w-md">
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-lg font-semibold tabular-nums">{data?.counts.upcoming ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">Upcoming</p>
                  </div>
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-lg font-semibold tabular-nums">{data?.counts.completed ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">Completed</p>
                  </div>
                  <div className="rounded-lg border border-border bg-card px-3 py-2">
                    <p className="text-lg font-semibold tabular-nums">{data?.counts.cancelled ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">Cancelled</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-border p-0.5">
                    {FILTERS.map((f) => (
                      <Button
                        key={f.id}
                        type="button"
                        size="sm"
                        variant={filter === f.id ? "default" : "ghost"}
                        className="rounded-md"
                        onClick={() => setFilter(f.id)}
                      >
                        {f.label}
                      </Button>
                    ))}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={refresh}
                    disabled={listStatus === "loading"}
                  >
                    <RefreshCw className={`size-4 ${listStatus === "loading" ? "animate-spin" : ""}`} data-icon="inline-start" />
                    Refresh
                  </Button>
                </div>
              </div>

              {listStatus === "loading" && !data && (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <Card key={i}>
                      <CardContent className="h-32 animate-pulse bg-muted/30 py-6" />
                    </Card>
                  ))}
                </div>
              )}

              {listError && (
                <Card className="border-destructive/40">
                  <CardContent className="flex items-start gap-3 py-4 text-sm">
                    <AlertCircle className="mt-0.5 size-4 text-destructive" aria-hidden />
                    <div>
                      <p className="font-medium text-destructive">Could not load appointments</p>
                      <p className="text-muted-foreground">{listError}</p>
                      <Button type="button" size="sm" variant="outline" className="mt-2" onClick={refresh}>
                        Retry
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              {!listError && data && data.appointments.length === 0 && (
                <Card>
                  <CardContent className="space-y-3 py-8 text-center text-sm">
                    <p className="font-medium">No appointments in this view</p>
                    <p className="text-muted-foreground">
                      {filter === "upcoming"
                        ? "No upcoming visits on file for this profile."
                        : filter === "past"
                          ? "No past visits on file for this profile."
                          : "No appointments on file for this profile yet."}
                    </p>
                    <Link href="/customer" className={cn(buttonVariants())}>
                      Book a service
                    </Link>
                  </CardContent>
                </Card>
              )}

              {data && data.appointments.length > 0 && (
                <ul className="space-y-3">
                  {data.appointments.map((item) => (
                    <li key={item.id}>
                      <AppointmentCard item={item} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}