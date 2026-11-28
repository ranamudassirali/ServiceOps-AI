import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { formatToolDuration } from "@/components/design-system/tool-execution-row";
import { StatusBadge } from "@/components/design-system/status-badge";
import { cn } from "@/lib/utils";
import { formatChicagoDateTime } from "@/lib/format/datetime";

export type PipelineEventKind = "agent" | "tool-read" | "tool-write" | "human" | "transaction";

export type PipelineEvent = {
  id: string;
  kind: PipelineEventKind;
  title: string;
  subtitle?: string;
  summary?: string;
  timestamp: string;
  meta?: string;
  success?: boolean;
};

const kindLabel: Record<PipelineEventKind, string> = {
  agent: "AI agent",
  "tool-read": "Read tool",
  "tool-write": "Write tool",
  human: "Human decision",
  transaction: "Database transaction",
};

const kindClass: Record<PipelineEventKind, string> = {
  agent: "border-primary/40 bg-primary/5",
  "tool-read": "border-border bg-muted/40",
  "tool-write": "border-warning/40 bg-warning/10",
  human: "border-warning/50 bg-warning/15",
  transaction: "border-success/40 bg-success/10",
};

export function buildPipelineEvents(input: {
  steps: Array<{
    agent_name: string;
    phase: string;
    summary: string;
    step_order: number;
    created_at: string;
    output_json: Record<string, unknown> | null;
  }>;
  tools: Array<{
    tool_name: string;
    success: boolean;
    operation_type: string;
    result_json: Record<string, unknown> | null;
    created_at: string;
  }>;
  humanLabels?: string[];
}): PipelineEvent[] {
  const events: PipelineEvent[] = [];

  for (const step of input.steps) {
    const model =
      step.output_json?.model != null && step.output_json.model !== ""
        ? String(step.output_json.model)
        : "not recorded";
    events.push({
      id: `step-${step.step_order}-${step.agent_name}`,
      kind: "agent",
      title: step.agent_name,
      subtitle: step.phase,
      summary: step.summary,
      timestamp: step.created_at,
      meta: `Model: ${model}`,
    });
  }

  for (const tool of input.tools) {
    const isTransaction =
      tool.tool_name.includes("confirm_workflow_booking") ||
      tool.tool_name.includes("apply_recovery") ||
      tool.tool_name.includes("RecoveryPlan");
    events.push({
      id: `tool-${tool.tool_name}-${tool.created_at}`,
      kind: isTransaction ? "transaction" : tool.operation_type === "write" ? "tool-write" : "tool-read",
      title: tool.tool_name,
      subtitle: tool.operation_type,
      timestamp: tool.created_at,
      meta: formatToolDuration(tool.result_json?.durationMs),
      success: tool.success,
    });
  }

  for (const label of input.humanLabels ?? []) {
    events.push({
      id: `human-${label}`,
      kind: "human",
      title: label,
      timestamp: "",
      summary: label,
    });
  }

  return events.sort((a, b) => {
    if (!a.timestamp) return 1;
    if (!b.timestamp) return -1;
    return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
  });
}

export function ExecutionPipeline({ events }: { events: PipelineEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">No persisted execution events for this workflow.</p>;
  }

  return (
    <ol className="relative space-y-0 border-l border-border pl-4">
      {events.map((event) => (
        <li key={event.id} className="pb-4 last:pb-0">
          <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-background bg-muted-foreground/60" />
          <p className="text-[11px] text-muted-foreground">
            {event.timestamp ? `${formatChicagoDateTime(event.timestamp)} · ` : ""}
            <span className="font-medium">{kindLabel[event.kind]}</span>
          </p>
          <div className={cn("mt-1 rounded-lg border p-3 text-sm", kindClass[event.kind])}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{event.title}</span>
              {event.success === false ? <StatusBadge tone="danger">Failed</StatusBadge> : null}
              {event.success === true && event.kind !== "agent" ? (
                <StatusBadge tone="success">Success</StatusBadge>
              ) : null}
            </div>
            {event.subtitle ? <p className="text-xs text-muted-foreground">{event.subtitle}</p> : null}
            {event.summary ? <p className="mt-1 text-sm">{event.summary}</p> : null}
            {event.meta ? <p className="mt-1 text-xs text-muted-foreground">{event.meta}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ToolExecutionsTable({
  tools,
}: {
  tools: Array<{
    tool_name: string;
    success: boolean;
    operation_type: string;
    result_json: Record<string, unknown> | null;
    created_at: string;
  }>;
}) {
  const [open, setOpen] = useState(true);

  if (tools.length === 0) return null;

  return <ToolDetailsTable tools={tools} open={open} onToggle={() => setOpen((v) => !v)} />;
}

function ToolDetailsTable({
  tools,
  open,
  onToggle,
}: {
  tools: Array<{
    tool_name: string;
    success: boolean;
    operation_type: string;
    result_json: Record<string, unknown> | null;
    created_at: string;
  }>;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="rounded-lg border border-border">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium"
        onClick={onToggle}
        aria-expanded={open}
      >
        Tool execution log ({tools.length})
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
      </button>
      {open ? (
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-2 font-medium">Tool</th>
                <th className="p-2 font-medium">Type</th>
                <th className="p-2 font-medium">Duration</th>
                <th className="p-2 font-medium">Result</th>
                <th className="p-2 font-medium">When (Chicago)</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={`${tool.tool_name}-${tool.created_at}`} className="border-t border-border">
                  <td className="p-2 font-mono text-xs">{tool.tool_name}</td>
                  <td className="p-2 capitalize">{tool.operation_type}</td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {formatToolDuration(tool.result_json?.durationMs)}
                  </td>
                  <td className="p-2">
                    <StatusBadge tone={tool.success ? "success" : "danger"}>{tool.success ? "OK" : "Failed"}</StatusBadge>
                  </td>
                  <td className="p-2 text-xs text-muted-foreground">{formatChicagoDateTime(tool.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}