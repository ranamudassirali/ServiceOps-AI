import { cn } from "@/lib/utils";

type SectionHeaderProps = {
  title: string;
  description?: string;
  step?: number;
  className?: string;
  actions?: React.ReactNode;
};

export function SectionHeader({ title, description, step, className, actions }: SectionHeaderProps) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-2", className)}>
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-foreground">
          {step != null ? (
            <span className="mr-2 font-mono text-xs font-medium text-muted-foreground">{step}.</span>
          ) : null}
          {title}
        </h2>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}