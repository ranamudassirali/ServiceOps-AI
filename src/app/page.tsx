import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  ClipboardList,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 lg:px-6">
          <p className="text-sm font-semibold tracking-tight">ServiceOps AI</p>
          <div className="flex items-center gap-2">
            <Link
              href="/how-it-works"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              How it works
            </Link>
            <Link href="/overview" className={cn(buttonVariants({ size: "sm" }))}>
              Open console
              <ArrowRight className="size-4" data-icon="inline-end" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="border-b border-border bg-muted/30">
          <div className="mx-auto max-w-6xl px-4 py-16 lg:px-6 lg:py-20">
            <Badge variant="secondary" className="mb-4">
              SSI Agent-A-Thon 2026 · Phase 1 foundation
            </Badge>
            <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              ServiceOps AI
            </h1>
            <p className="mt-3 text-lg text-primary">Understand. Plan. Act. Recover.</p>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground">
              A multi-agent operations command center for US field service businesses—starting
              with HVAC. Specialized agents collaborate to book service, run tools against your
              schedule, validate decisions, and recover when technicians become unavailable.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/overview" className={cn(buttonVariants())}>
                Explore the console shell
              </Link>
              <Link href="/how-it-works" className={cn(buttonVariants({ variant: "outline" }))}>
                Architecture overview
              </Link>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-14 lg:px-6">
          <h2 className="text-xl font-semibold tracking-tight">Core workflows (planned)</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Phase 1 establishes the stack and UI shell. End-to-end agent orchestration lands in
            Phase 2+.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <WorkflowCard
              title="Autonomous Service Booking"
              icon={CalendarCheck}
              items={[
                "Customer request intake and triage",
                "Pricing, eligibility, and scheduling tools",
                "Supervisor validation before booking",
              ]}
            />
            <WorkflowCard
              title="Autonomous Service Recovery"
              icon={Sparkles}
              highlight
              items={[
                "Impact analysis when a tech drops off",
                "Alternative strategies and approvals",
                "Schedule updates and notification records",
              ]}
            />
          </div>
        </section>

        <section className="border-t border-border bg-card">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-14 lg:grid-cols-3 lg:px-6">
            <Feature
              icon={Users}
              title="Built for SMB operators"
              body="Designed for dispatchers and owners at small and mid-sized HVAC shops—not a generic chat widget."
            />
            <Feature
              icon={ClipboardList}
              title="Evidence, not hype"
              body="The product will show concise agent decisions and real tool execution logs—never hidden chain-of-thought."
            />
            <Feature
              icon={Shield}
              title="Demo-safe by default"
              body="Synthetic data only. No SSI client data. Credentials stay server-side on Vercel."
            />
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        ServiceOps AI · Field service agentic operations · Hackathon build in progress
      </footer>
    </div>
  );
}

function WorkflowCard({
  title,
  icon: Icon,
  items,
  highlight,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  items: string[];
  highlight?: boolean;
}) {
  return (
    <article
      className={cn(
        "rounded-lg border border-border bg-background p-5",
        highlight && "border-primary/30 bg-primary/[0.03]"
      )}
    >
      <div className="flex items-start gap-3">
        <div className="flex size-9 items-center justify-center rounded-md bg-muted text-primary">
          <Icon className="size-4" aria-hidden />
        </div>
        <div className="flex-1">
          <h3 className="font-medium tracking-tight">{title}</h3>
          {highlight ? (
            <p className="mt-1 text-xs font-medium text-primary">Signature innovation</p>
          ) : null}
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            {items.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-primary/70" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
}

function Feature({
  icon: Icon,
  title,
  body,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
}) {
  return (
    <div>
      <Icon className="size-5 text-primary" aria-hidden />
      <h3 className="mt-3 font-medium">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}