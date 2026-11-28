import type { Metadata } from "next";

import { PageHeader } from "@/components/design-system/page-header";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Security",
};

const items = [
  {
    title: "Demo session isolation",
    body: "Operational queries are scoped by demo_session_id. Each interactive demo receives an isolated synthetic workspace.",
  },
  {
    title: "Server-side tool execution",
    body: "Agents invoke tools through server routes. The browser never receives service-role credentials or provider API keys.",
  },
  {
    title: "Grounded business data",
    body: "Texas Comfort HVAC seed data is synthetic. The product does not ingest SSI or real client records in this build.",
  },
  {
    title: "Human approval gates",
    body: "Recovery schedule changes require explicit manager approval. Booking confirmation requires customer authorization in the Service Desk.",
  },
  {
    title: "Deterministic validation",
    body: "Supervisor checks reconcile agent output against catalogue, policy, and scheduling constraints before approval readiness.",
  },
  {
    title: "Transactional writes",
    body: "Booking and recovery mutations use Postgres RPCs for atomic updates, notifications, and workflow completion.",
  },
  {
    title: "Simulated notifications",
    body: "SMS and email entries are stored for audit only — they are not sent to real recipients in the demo environment.",
  },
];

export default function SecurityPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Security & trust"
        description="Implemented protections for the hackathon demo. Phase 7 hardening (rate limits, production auth, external monitoring) is not claimed here."
      />

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item) => (
          <Card key={item.title} className="shadow-none">
            <CardContent className="p-5">
              <h2 className="text-sm font-semibold">{item.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        This demo does not assert SOC 2, HIPAA, GDPR, or other certifications. LLM calls default to mock execution
        unless live mode is explicitly enabled on the server.
      </p>
    </div>
  );
}