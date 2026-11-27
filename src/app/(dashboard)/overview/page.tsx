import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

export const metadata: Metadata = {
  title: "Overview",
};

export default function OverviewPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <Badge variant="secondary">Phase 1</Badge>
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Dashboard metrics, demo session controls, and live agent runs will appear here in Phase
          2. This shell validates navigation, layout, and styling for the enterprise console.
        </p>
      </div>

      <Separator />

      <section className="grid gap-4 md:grid-cols-3">
        <MetricCard label="Active workflows" value="—" hint="Booking + recovery runs" />
        <MetricCard label="Pending approvals" value="—" hint="Human-in-the-loop queue" />
        <MetricCard label="Schedule risk" value="—" hint="Recovery impact score" />
      </section>

      <section className="rounded-lg border border-border bg-background p-5">
        <h2 className="text-sm font-medium">What is implemented now</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Next.js App Router foundation with TypeScript strict mode</li>
          <li>Shadcn UI + Tailwind enterprise light theme</li>
          <li>Navigation shell for future operational modules</li>
          <li>Architecture docs and Cursor rules for consistent build-out</li>
        </ul>
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-background p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}