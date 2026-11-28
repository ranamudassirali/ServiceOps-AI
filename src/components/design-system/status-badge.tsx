import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

const toneClass: Record<StatusTone, string> = {
  neutral: "",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/40 bg-warning/20 text-warning-foreground",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
  info: "border-primary/30 bg-primary/10 text-primary",
};

export function StatusBadge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: StatusTone;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn("font-medium capitalize", toneClass[tone], className)}>
      {children}
    </Badge>
  );
}

export function workflowStatusTone(status: string): StatusTone {
  switch (status) {
    case "completed":
    case "confirmed":
    case "applied":
      return "success";
    case "awaiting_approval":
    case "awaiting_confirmation":
    case "running":
    case "in_progress":
      return "warning";
    case "failed":
    case "cancelled":
    case "rejected":
      return "danger";
    default:
      return "neutral";
  }
}