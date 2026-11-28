"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { EmptyState } from "@/components/design-system/empty-state";
import { ErrorState } from "@/components/design-system/error-state";
import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { StatusBadge, workflowStatusTone } from "@/components/design-system/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type ApprovalRow = {
  id: string;
  subject_type: string;
  subject_id: string;
  status: string;
  requested_by: string | null;
  createdChicago: string;
  decidedChicago: string | null;
  decision_notes: string | null;
};

export function ApprovalsClient() {
  const [rows, setRows] = useState<ApprovalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/operations/approvals");
      const data = await res.json();
      if (res.status === 401) {
        setRows([]);
        setError("Initialize a demo session from Overview or Service Desk first.");
        return;
      }
      if (!res.ok) throw new Error(data.message ?? "Failed to load approvals");
      setRows(data.approvals ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load approvals");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/operations/approvals");
        const data = await res.json();
        if (cancelled) return;
        if (res.status === 401) {
          setRows([]);
          setError("Initialize a demo session from Overview or Service Desk first.");
          return;
        }
        if (!res.ok) throw new Error(data.message ?? "Failed to load approvals");
        setRows(data.approvals ?? []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load approvals");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No approval records"
        description="Recovery manager approvals appear here after supervisor validation. Booking confirmations stay on the Service Desk."
        action={
          <Button type="button" variant="outline" onClick={() => void load()}>
            Refresh
          </Button>
        }
      />
    );
  }

  const pending = rows.filter((r) => r.status === "pending");

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {pending.length} pending · {rows.length} total in this demo session.
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Status</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Notes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <StatusBadge tone={workflowStatusTone(row.status)}>{row.status}</StatusBadge>
                </TableCell>
                <TableCell className="capitalize">{row.subject_type.replaceAll("_", " ")}</TableCell>
                <TableCell>
                  <code className="text-xs">{row.subject_id}</code>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{row.createdChicago}</TableCell>
                <TableCell className="max-w-xs truncate text-xs text-muted-foreground">
                  {row.decision_notes ?? "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Active recovery approvals:{" "}
        <Link href="/recovery" className="text-primary hover:underline">
          Recovery Center
        </Link>
      </p>
    </div>
  );
}