"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ErrorState } from "@/components/design-system/error-state";
import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { StatusBadge, workflowStatusTone } from "@/components/design-system/status-badge";
import { DALLAS_TIMEZONE } from "@/lib/format/datetime";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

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
        All times shown in <strong className="font-medium text-foreground">{DALLAS_TIMEZONE}</strong> (Dallas operating
        timezone). Storage remains UTC in the database.
      </p>

      <div className="flex flex-wrap items-end gap-4">
        <FilterSelect
          label="Status"
          value={statusFilter}
          onChange={(e) => {
            setLoading(true);
            setStatusFilter(e.target.value);
          }}
        >
          <option value="">All statuses</option>
          <option value="scheduled">scheduled</option>
          <option value="confirmed">confirmed</option>
          <option value="in_progress">in_progress</option>
          <option value="completed">completed</option>
          <option value="cancelled">cancelled</option>
        </FilterSelect>
        <FilterSelect
          label="Technician"
          value={technicianFilter}
          onChange={(e) => setTechnicianFilter(e.target.value)}
        >
          <option value="">All technicians</option>
          {technicians.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </FilterSelect>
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

      {error ? <ErrorState message={error} onRetry={load} /> : null}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No appointments match filters.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead>When (Chicago)</TableHead>
                <TableHead>Technician</TableHead>
                <TableHead>Service</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Ref</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-xs">{row.scheduledStartChicago}</TableCell>
                  <TableCell>{row.technicianName}</TableCell>
                  <TableCell>
                    <span className="font-medium">{row.serviceCode}</span>
                    <span className="text-muted-foreground"> · {row.serviceName}</span>
                  </TableCell>
                  <TableCell>
                    {row.customerName}
                    {row.customerRef ? (
                      <span className="text-muted-foreground"> ({row.customerRef})</span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={workflowStatusTone(row.status)}>{row.status.replaceAll("_", " ")}</StatusBadge>
                  </TableCell>
                  <TableCell>
                    <code className="text-xs">{row.id.slice(0, 8)}…</code>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  children: React.ReactNode;
}) {
  const id = `dispatch-filter-${label.toLowerCase()}`;
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <select
        id={id}
        className="flex h-9 min-w-40 rounded-lg border border-input bg-background px-3 text-sm"
        value={value}
        onChange={onChange}
      >
        {children}
      </select>
    </div>
  );
}