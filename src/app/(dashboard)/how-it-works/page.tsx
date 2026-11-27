import type { Metadata } from "next";

import { Separator } from "@/components/ui/separator";

export const metadata: Metadata = {
  title: "How It Works",
};

const agents = [
  "Planner Agent — orchestrates workflow steps and replanning bounds",
  "Customer Intake Agent — extracts request details from customer messages",
  "Triage Agent — classifies urgency, service type, and eligibility",
  "Recovery Agent — proposes strategies when technicians become unavailable",
  "Supervisor Agent — validates cross-agent outcomes before execution",
  "Communication Agent — drafts customer-facing confirmations (Haiku where possible)",
];

const toolGroups = [
  "Customer lookup/creation, service area validation, policy retrieval",
  "Pricing, technician eligibility, availability, appointment creation",
  "Conflict checks, impact analysis, recovery validation, schedule updates",
  "Notification records for auditability",
];

export default function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">How It Works</h1>
        <p className="text-sm text-muted-foreground">
          ServiceOps AI is a coordinated team of LLM agents that call deterministic business tools
          on the server. The UI exposes concise decision summaries and tool execution evidence—
          not private reasoning traces.
        </p>
      </div>

      <Separator />

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Workflow A — Autonomous Service Booking</h2>
        <p className="text-sm text-muted-foreground">
          Customer request → planner → intake → triage → tools (scheduling, quotation) → supervisor
          → confirmation → persisted booking.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Workflow B — Autonomous Service Recovery</h2>
        <p className="text-sm text-muted-foreground">
          Technician unavailable → impact analysis → recovery planning → supervisor → human
          approval → schedule updates → customer notification records.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Planned LLM agents</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {agents.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Shared deterministic tools</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {toolGroups.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}