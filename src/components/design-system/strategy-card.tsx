import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/design-system/status-badge";
import { formatUsdFromCents } from "@/lib/format/money";

const STRATEGY_LABELS: Record<string, string> = {
  customer_first: "Customer First",
  revenue_first: "Revenue First",
  efficiency_first: "Efficiency First",
};

export function StrategyCard({
  strategyId,
  metrics,
  recommended,
  convergedNote,
  selected,
  onSelect,
}: {
  strategyId: string;
  metrics: Record<string, number>;
  recommended?: boolean;
  convergedNote?: string;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const title = STRATEGY_LABELS[strategyId] ?? strategyId;

  return (
    <Card
      className={cn(
        "cursor-pointer shadow-none transition-colors",
        selected && "border-primary ring-1 ring-primary/30",
        recommended && "border-primary/50",
      )}
      onClick={onSelect}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={
        onSelect
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
    >
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{title}</CardTitle>
          {recommended ? <StatusBadge tone="info">Recommended</StatusBadge> : null}
        </div>
        {convergedNote ? <p className="text-xs text-muted-foreground">{convergedNote}</p> : null}
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <Row label="Recovered appointments" value={metrics.recoveredCount ?? "—"} />
        <Row label="Unresolved" value={metrics.unresolvedCount ?? "—"} />
        <Row label="Booking value preserved" value={formatUsdFromCents(metrics.scheduledValuePreservedCents)} />
        <Row label="Avg delay (min)" value={metrics.averageDelayMinutes ?? "—"} />
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}