"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type AppointmentRow = {
  id: string;
  status: string;
  scheduledStart: string;
  scheduledEnd: string;
  scheduledStartChicago: string;
  quotedPriceCents: number;
  customerName: string;
  customerRef: string | null;
  technicianName: string;
  serviceCode: string;
  serviceName: string;
};

async function fetchAppointments(statusFilter: string): Promise<AppointmentRow[]> {
  const params = new URLSearchParams();
  if (statusFilter) params.set("status", statusFilter);
  const res = await fetch(`/api/dispatch/appointments?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.message ?? "Failed to load appointments");
  return (data.appointments ?? []) as AppointmentRow[];
}

export function DispatchBoardClient() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [technicianFilter, setTechnicianFilter] = useState("");
  const [allRows, setAllRows] = useState<AppointmentRow[]>([]);
  const [refreshToken, setRefreshToken] = useState(0);

  const reload = useCallback(() => {
    setRefreshToken((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchAppointments(statusFilter)
      .then((rows) => {
        if (!cancelled) {
          setAllRows(rows);
          setError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Load failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, refreshToken]);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    reload();
  }, [reload]);

  const rows = useMemo(
    () =>
      technicianFilter ? allRows.filter((r) => r.technicianName === technicianFilter) : allRows,
    [allRows, technicianFilter],
  );

  const technicians = [...new Map(allRows.map((r) => [r.technicianName, r.technicianName])).values()];

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Session-scoped appointments from Supabase (storage UTC, display America/Chicago). Synthetic seed data and newly
        confirmed bookings appear here.
      </p>

      <div className="flex flex-wrap gap-2">
        <select
          className="rounded-md border px-2 py-1 text-sm"
          value={statusFilter}
          onChange={(e) => {
            setLoading(true);
            setStatusFilter(e.target.value);
          }}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="scheduled">scheduled</option>
          <option value="confirmed">confirmed</option>
          <option value="in_progress">in_progress</option>
          <option value="completed">completed</option>
          <option value="cancelled">cancelled</option>
        </select>
        <select
          className="rounded-md border px-2 py-1 text-sm"
          value={technicianFilter}
          onChange={(e) => setTechnicianFilter(e.target.value)}
          aria-label="Filter by technician"
        >
          <option value="">All technicians</option>
          {technicians.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" variant="outline" onClick={load} disabled={loading}>
          Refresh
        </Button>
        <Link href="/service-desk" className="inline-flex h-8 items-center rounded-md border px-3 text-sm">
          Service Desk
        </Link>
        <Link href="/mission-control" className="inline-flex h-8 items-center rounded-md border px-3 text-sm">
          Mission Control
        </Link>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading appointments…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No appointments match filters.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b bg-muted/40">
              <tr>
                <th className="p-3 font-medium">When (Chicago)</th>
                <th className="p-3 font-medium">Technician</th>
                <th className="p-3 font-medium">Service</th>
                <th className="p-3 font-medium">Customer</th>
                <th className="p-3 font-medium">Status</th>
                <th className="p-3 font-medium">Ref</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <td className="p-3">{row.scheduledStartChicago}</td>
                  <td className="p-3">{row.technicianName}</td>
                  <td className="p-3">
                    <span className="font-medium">{row.serviceCode}</span>
                    <span className="text-muted-foreground"> · {row.serviceName}</span>
                  </td>
                  <td className="p-3">
                    {row.customerName}
                    {row.customerRef ? (
                      <span className="text-muted-foreground"> ({row.customerRef})</span>
                    ) : null}
                  </td>
                  <td className="p-3">
                    <Badge variant="outline">{row.status}</Badge>
                  </td>
                  <td className="p-3">
                    <code className="text-xs">{row.id.slice(0, 8)}…</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}