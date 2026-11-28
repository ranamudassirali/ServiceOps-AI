import type { Metadata } from "next";

import { PageHeader } from "@/components/design-system/page-header";
import {
  BOOKING_WORKFLOW_MAP,
  RECOVERY_WORKFLOW_MAP,
  WorkflowTimeline,
} from "@/components/design-system/workflow-timeline";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "How It Works",
};

const bookingAgents = [
  "Planner — workflow plan and clarification bounds (Sonnet)",
  "Customer Intake — identity, address, and preferences (Haiku)",
  "Triage — service code, urgency, and safety flags (Haiku)",
  "Supervisor — validates proposal vs catalogue and constraints (Sonnet)",
];

const recoveryAgents = [
  "Impact Analysis — affected appointments and value at risk",
  "Strategy generation — deterministic Customer / Revenue / Efficiency candidates",
  "Recovery Planner — narrative rationale and tradeoffs (Sonnet)",
  "Supervisor — deterministic validation plus optional LLM narrative",
];

export default function HowItWorksPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="How It Works"
        description="Specialized agents call deterministic business tools on the server. The UI shows concise summaries and tool evidence — not private reasoning traces."
      />

      <Card className="shadow-none">
        <CardContent className="space-y-3 p-5">
          <h2 className="text-sm font-semibold">Workflow A — Autonomous service booking</h2>
          <WorkflowTimeline nodes={BOOKING_WORKFLOW_MAP} />
          <p className="text-sm text-muted-foreground">
            Customer request → agents → scheduling and pricing tools → supervisor validation → customer confirmation →
            transactional <code className="text-xs">confirm_workflow_booking</code> RPC.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {bookingAgents.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="shadow-none">
        <CardContent className="space-y-3 p-5">
          <h2 className="text-sm font-semibold">Workflow B — Autonomous service recovery</h2>
          <WorkflowTimeline nodes={RECOVERY_WORKFLOW_MAP} />
          <p className="text-sm text-muted-foreground">
            Technician unavailable → impact analysis → strategy comparison → supervisor validation → manager approval →
            transactional <code className="text-xs">apply_recovery_plan_transactional</code> RPC.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {recoveryAgents.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <section className="grid gap-4 md:grid-cols-2">
        <Card className="shadow-none">
          <CardContent className="p-5 text-sm text-muted-foreground">
            <h3 className="font-semibold text-foreground">Deterministic tools</h3>
            <p className="mt-2">
              Pricing, eligibility, scheduling math, impact analysis, and database writes run in TypeScript with Zod
              validation — not invented by the LLM.
            </p>
          </CardContent>
        </Card>
        <Card className="shadow-none">
          <CardContent className="p-5 text-sm text-muted-foreground">
            <h3 className="font-semibold text-foreground">Human approval &amp; evidence</h3>
            <p className="mt-2">
              Supervisor validation and manager approval gates precede mutations. Mission Control persists agent steps
              and tool execution records for audit.
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}