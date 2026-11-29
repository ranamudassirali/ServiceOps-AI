"use client";

import { useEffect, useState } from "react";

import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { StatusBadge } from "@/components/design-system/status-badge";
import { formatChicagoDateTime } from "@/lib/format/datetime";
import type { RecoveryAssignment, RecoveryPlanPayload } from "@/lib/tools/logic/recovery";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type TechMap = Map<string, string>;

export function RecoveryAssignmentTable({
  planId,
  techniciansById,
}: {
  planId: string | null | undefined;
  techniciansById: TechMap;
}) {
  const [assignments, setAssignments] = useState<RecoveryAssignment[]>([]);
  const [baseline, setBaseline] = useState<RecoveryPlanPayload["baseline"]>({});
  const [loading, setLoading] = useState(Boolean(planId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Data fetch keyed to planId; load-on-mount pattern for recovery plan assignments.
    if (!planId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/recovery/plans/${planId}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.message ?? "Failed to load plan");
        if (cancelled) return;
        setAssignments(json.assignments ?? []);
        setBaseline(json.baseline ?? {});
        setError(null);
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load plan");
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [planId]);

  if (!planId) return null;
  if (loading && assignments.length === 0) return <LoadingSkeleton rows={3} />;
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (assignments.length === 0) return <p className="text-sm text-muted-foreground">No assignment rows in plan.</p>;

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table className="min-w-[720px] text-sm">
        <TableHeader>
          <TableRow>
            <TableHead>Original tech</TableHead>
            <TableHead>Replacement</TableHead>
            <TableHead>Original time (Chicago)</TableHead>
            <TableHead>Proposed time (Chicago)</TableHead>
            <TableHead>Delay</TableHead>
            <TableHead>Outcome</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {assignments.map((row) => {
            const base = baseline?.[row.appointmentId];
            const delayLabel = (() => {
              if (!base?.start || !row.newStart) return "—";
              const deltaMin = Math.round(
                (new Date(row.newStart).getTime() - new Date(base.start).getTime()) / 60_000,
              );
              if (deltaMin === 0) return "Same time";
              if (deltaMin < 0) return `Moved earlier (${Math.abs(deltaMin)} min)`;
              return `Moved later (${deltaMin} min)`;
            })();
            return (
              <TableRow key={row.appointmentId}>
                <TableCell>{techniciansById.get(row.fromTechnicianId) ?? row.fromTechnicianId.slice(0, 8)}</TableCell>
                <TableCell>
                  {row.unresolved
                    ? "—"
                    : row.toTechnicianId
                      ? (techniciansById.get(row.toTechnicianId) ?? row.toTechnicianId.slice(0, 8))
                      : "—"}
                </TableCell>
                <TableCell className="text-xs">{base ? formatChicagoDateTime(base.start) : "—"}</TableCell>
                <TableCell className="text-xs">
                  {row.unresolved ? "—" : row.newStart ? formatChicagoDateTime(row.newStart) : "Same time"}
                </TableCell>
                <TableCell className="text-xs tabular-nums">{delayLabel}</TableCell>
                <TableCell>
                  {row.unresolved ? (
                    <StatusBadge tone="warning">{row.reason ?? "Unresolved"}</StatusBadge>
                  ) : (
                    <StatusBadge tone="success">Recovered</StatusBadge>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}