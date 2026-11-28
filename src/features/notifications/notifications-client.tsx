"use client";

import { useCallback, useEffect, useState } from "react";

import { EmptyState } from "@/components/design-system/empty-state";
import { ErrorState } from "@/components/design-system/error-state";
import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { StatusBadge } from "@/components/design-system/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

type NotificationRow = {
  id: string;
  channel: string;
  status: string;
  recipient: string;
  subject: string | null;
  bodyPreview: string | null;
  customerName: string | null;
  createdChicago: string;
  simulated: boolean;
};

export function NotificationsClient() {
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/operations/notifications");
      const data = await res.json();
      if (res.status === 401) {
        setError("Initialize a demo session to view the notification outbox.");
        return;
      }
      if (!res.ok) throw new Error(data.message ?? "Failed to load notifications");
      setRows(data.notifications ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notifications");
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
        const res = await fetch("/api/operations/notifications");
        const data = await res.json();
        if (cancelled) return;
        if (res.status === 401) {
          setError("Initialize a demo session to view the notification outbox.");
          return;
        }
        if (!res.ok) throw new Error(data.message ?? "Failed to load notifications");
        setRows(data.notifications ?? []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load notifications");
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
        title="No notifications yet"
        description="Simulated SMS and email records appear after booking confirmation or recovery execution."
      />
    );
  }

  return (
    <div className="space-y-4">
      <Badge variant="secondary" className="font-normal">
        Simulated delivery — no messages leave this demo environment
      </Badge>
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.id}>
            <Card className="shadow-none">
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="info">{row.channel}</StatusBadge>
                  <StatusBadge tone="neutral">{row.status.replaceAll("_", " ")}</StatusBadge>
                  <span className="text-xs text-muted-foreground">{row.createdChicago}</span>
                </div>
                <p className="text-sm font-medium">{row.subject ?? "Customer notification"}</p>
                <p className="text-xs text-muted-foreground">
                  To: {row.recipient}
                  {row.customerName ? ` · ${row.customerName}` : ""}
                </p>
                {row.bodyPreview ? <p className="text-sm text-muted-foreground">{row.bodyPreview}</p> : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}