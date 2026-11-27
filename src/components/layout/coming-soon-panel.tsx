import { Badge } from "@/components/ui/badge";

type ComingSoonPanelProps = {
  title: string;
  description: string;
};

export function ComingSoonPanel({ title, description }: ComingSoonPanelProps) {
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Badge variant="outline">Planned</Badge>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
      <p className="text-sm text-muted-foreground">
        This module is part of the Phase 2+ roadmap. The navigation shell is in place so agent
        workflows can wire in without restructuring the app.
      </p>
    </div>
  );
}