import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";

type MetricCardProps = {
  label: string;
  value: React.ReactNode;
  hint?: string;
  className?: string;
  tone?: "default" | "success" | "warning" | "danger";
};

const toneClasses: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  default: "",
  success: "text-success",
  warning: "text-warning-foreground",
  danger: "text-destructive",
};

export function MetricCard({ label, value, hint, className, tone = "default" }: MetricCardProps) {
  return (
    <Card className={cn("shadow-none", className)}>
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className={cn("text-2xl font-semibold tabular-nums tracking-tight", toneClasses[tone])}>{value}</p>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}