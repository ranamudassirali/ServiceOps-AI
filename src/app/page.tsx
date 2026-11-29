import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  RotateCcw,
  Shield,
  Users,
} from "lucide-react";

import { WorkflowTimeline, BOOKING_WORKFLOW_MAP, RECOVERY_WORKFLOW_MAP } from "@/components/design-system/workflow-timeline";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border bg-background/90">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 lg:px-6">
          <p className="text-sm font-semibold tracking-tight text-foreground">ServiceOps AI</p>
          <nav className="flex items-center gap-3 text-sm">
            <Link href="/customer" className="text-muted-foreground hover:text-foreground">
              Book a service
            </Link>
            <Link href="/how-it-works" className="text-muted-foreground hover:text-foreground">
              See how it works
            </Link>
            <Link href="/overview" className={cn(buttonVariants({ size: "sm" }))}>
              Operations Console
              <ArrowRight className="size-4" data-icon="inline-end" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="border-b border-border bg-muted/35">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 lg:grid-cols-2 lg:items-center lg:px-6 lg:py-20">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">SSI Agent-A-Thon · Field service operations</p>
              <h1 className="mt-4 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                Keep field operations moving, even when plans fall apart.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
                ServiceOps AI coordinates intelligent service booking, technician scheduling, and disruption recovery
                through specialized AI agents and human-approved execution.
              </p>
              <HeroCtas />
              <p className="mt-6 text-xs text-muted-foreground">
                Interactive demo uses synthetic Texas Comfort HVAC data only. No signup required.
              </p>
            </div>
            <HeroIllustration />
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-14 lg:px-6">
          <h2 className="text-xl font-semibold tracking-tight">Two coordinated workflows</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Deterministic business tools own pricing and scheduling math. Agents plan and validate. Humans approve
            before any transactional writes.
          </p>
          <div className="mt-8 grid gap-5 lg:grid-cols-2">
            <WorkflowCard
              title="Autonomous service booking"
              icon={CalendarCheck}
              body="Customer intake, triage, quoting, slot selection, and supervisor validation — then your confirmation commits the booking in one atomic, auditable step."
              href="/service-desk"
              map={BOOKING_WORKFLOW_MAP}
            />
            <WorkflowCard
              title="Autonomous service recovery"
              icon={RotateCcw}
              highlight
              body="When a technician drops off, compare Customer First, Revenue First, and Efficiency First strategies grounded in your real schedule, approve with a manager, and apply the recovery plan safely."
              href="/recovery"
              map={RECOVERY_WORKFLOW_MAP}
            />
          </div>
        </section>

        <section className="border-y border-border bg-card">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4 lg:px-6">
            <Feature icon={Users} title="Built for dispatchers" body="Operational UX for HVAC SMBs — not a generic chat widget." />
            <Feature icon={ClipboardList} title="Evidence, not hype" body="Mission Control shows agent summaries and tool logs — never hidden chain-of-thought." />
            <Feature icon={CheckCircle2} title="Human in the loop" body="Supervisor validation and manager approval gates before schedule mutations." />
            <Feature icon={Shield} title="Demo-safe by default" body="Isolated demo sessions, server-side tools, and simulated notifications." />
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between lg:px-6">
          <p>ServiceOps AI · Autonomous Field Service Operations &amp; Recovery</p>
          <div className="flex gap-4">
            <Link href="/security" className="hover:text-foreground">
              Security
            </Link>
            <Link href="/how-it-works" className="hover:text-foreground">
              Architecture
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function HeroCtas() {
  return (
    <div className="mt-8 flex flex-wrap gap-3">
      <Link href="/customer" className={cn(buttonVariants())}>
        Book a service
      </Link>
      <Link href="/overview" className={cn(buttonVariants({ variant: "outline" }))}>
        Operations Console
      </Link>
      <Link href="/how-it-works" className={cn(buttonVariants({ variant: "ghost" }))}>
        See how it works
      </Link>
    </div>
  );
}

function HeroIllustration() {
  const steps = [
    "Technician unavailable",
    "Impact analysis",
    "Recovery planner",
    "Supervisor",
    "Human approval",
    "Recovery apply",
  ];

  return (
    <Card className="overflow-hidden border-border shadow-sm">
      <CardContent className="space-y-4 p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Architecture illustration · not a live execution record
        </p>
        <p className="text-sm font-medium text-foreground">Signature autonomous recovery path</p>
        <ol className="space-y-2">
          {steps.map((label, index) => (
            <li key={label} className="flex items-center gap-3 text-sm">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/5 text-xs font-semibold text-primary">
                {index + 1}
              </span>
              <span>{label}</span>
              {index < steps.length - 1 ? <span className="ml-auto text-muted-foreground">↓</span> : null}
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">
          Synthetic Texas Comfort HVAC demo data. Mock LLM by default; scheduling tools and transactional writes are real
          against your isolated session.
        </p>
      </CardContent>
    </Card>
  );
}

function WorkflowCard({
  title,
  icon: Icon,
  body,
  href,
  map,
  highlight,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  body: string;
  href: string;
  map: typeof BOOKING_WORKFLOW_MAP;
  highlight?: boolean;
}) {
  return (
    <article
      className={cn(
        "flex flex-col rounded-lg border border-border bg-background p-5",
        highlight && "border-primary/35",
      )}
    >
      <div className="flex items-start gap-3">
        <div className="flex size-10 items-center justify-center rounded-md bg-muted text-primary">
          <Icon className="size-5" aria-hidden />
        </div>
        <div className="flex-1 space-y-2">
          <h3 className="font-semibold tracking-tight">{title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
          <WorkflowTimeline nodes={map} />
          <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Open workspace
            <ArrowRight className="size-3.5" />
          </Link>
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
      <h3 className="mt-3 text-sm font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}