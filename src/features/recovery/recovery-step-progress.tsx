import { cn } from "@/lib/utils";

const STEPS = [
  "Report disruption",
  "Impact analysis",
  "Compare strategies",
  "Supervisor validation",
  "Approve & apply",
] as const;

export function RecoveryStepProgress({
  currentIndex,
  completed,
}: {
  currentIndex: number;
  completed?: boolean;
}) {
  return (
    <ol className="grid gap-2 sm:grid-cols-5">
      {STEPS.map((label, index) => {
        const stepNum = index + 1;
        const done = completed || index < currentIndex;
        const active = !completed && index === currentIndex;
        return (
          <li
            key={label}
            className={cn(
              "rounded-lg border px-2 py-2 text-center text-xs",
              done && "border-success/40 bg-success/10",
              active && "border-primary ring-1 ring-primary/30",
              !done && !active && "border-border bg-muted/30 text-muted-foreground",
            )}
          >
            <span className="font-mono text-[10px] text-muted-foreground">{stepNum}</span>
            <p className="mt-0.5 font-medium leading-tight">{label}</p>
          </li>
        );
      })}
    </ol>
  );
}

export function deriveRecoveryStepIndex(input: {
  disruptionId: string | null;
  hasImpact: boolean;
  hasStrategies: boolean;
  hasSupervisor: boolean;
  awaitingApproval: boolean;
  completed: boolean;
}): number {
  if (!input.disruptionId) return 0;
  if (!input.hasImpact) return 1;
  if (!input.hasStrategies) return 1;
  if (!input.hasSupervisor) return 2;
  if (input.awaitingApproval) return 4;
  if (input.completed) return 4;
  return 3;
}