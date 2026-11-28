import { cn } from "@/lib/utils";

export type WorkflowMapNode = {
  id: string;
  label: string;
  kind: "agent" | "tool" | "human" | "orchestrator" | "transaction";
  active?: boolean;
  completed?: boolean;
};

const kindStyles: Record<WorkflowMapNode["kind"], string> = {
  agent: "border-primary/40 bg-primary/5",
  tool: "border-border bg-muted/50",
  human: "border-warning/50 bg-warning/15",
  orchestrator: "border-border bg-background",
  transaction: "border-success/40 bg-success/10",
};

export function WorkflowTimeline({ nodes }: { nodes: WorkflowMapNode[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {nodes.map((node, index) => (
        <li key={node.id} className="flex items-center gap-2">
          <span
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs font-medium",
              kindStyles[node.kind],
              node.active && "ring-2 ring-primary/40",
              node.completed && !node.active && "opacity-90",
            )}
          >
            {node.label}
          </span>
          {index < nodes.length - 1 ? (
            <span className="text-muted-foreground" aria-hidden>
              →
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export const BOOKING_WORKFLOW_MAP: WorkflowMapNode[] = [
  { id: "planner", label: "Planner", kind: "agent" },
  { id: "intake", label: "Intake", kind: "agent" },
  { id: "triage", label: "Triage", kind: "agent" },
  { id: "tools", label: "Business Tools", kind: "tool" },
  { id: "supervisor", label: "Supervisor", kind: "agent" },
  { id: "confirm", label: "Customer Confirmation", kind: "human" },
  { id: "booking", label: "Transactional Booking", kind: "transaction" },
];

export const RECOVERY_WORKFLOW_MAP: WorkflowMapNode[] = [
  { id: "impact", label: "Impact Analysis", kind: "agent" },
  { id: "strategy", label: "Strategy Generation", kind: "orchestrator" },
  { id: "planner", label: "Recovery Planner", kind: "agent" },
  { id: "supervisor", label: "Supervisor", kind: "agent" },
  { id: "approval", label: "Manager Approval", kind: "human" },
  { id: "recovery", label: "Transactional Recovery", kind: "transaction" },
];