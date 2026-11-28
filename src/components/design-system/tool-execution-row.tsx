import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/design-system/status-badge";

export function formatToolDuration(durationMs: unknown): string {
  if (typeof durationMs !== "number") return "Duration not measured";
  if (durationMs <= 0) return "Duration not measured";
  if (durationMs < 1000) return `${durationMs} ms`;
  return `${(durationMs / 1000).toFixed(2)} s`;
}

export function ToolExecutionRow({
  toolName,
  success,
  operationType,
  durationMs,
  meta,
}: {
  toolName: string;
  success: boolean;
  operationType: string;
  durationMs?: unknown;
  meta?: string;
}) {
  return (
  <div className="rounded-lg border border-border bg-card p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <code className="text-xs font-medium">{toolName}</code>
      <div className="flex items-center gap-2">
        <Badge variant="outline" className="font-normal capitalize">
          {operationType}
        </Badge>
        <StatusBadge tone={success ? "success" : "danger"}>{success ? "Success" : "Failed"}</StatusBadge>
      </div>
    </div>
    <p className="mt-2 text-xs text-muted-foreground">
      {formatToolDuration(durationMs)}
      {meta ? ` · ${meta}` : ""}
    </p>
  </div>
  );
}