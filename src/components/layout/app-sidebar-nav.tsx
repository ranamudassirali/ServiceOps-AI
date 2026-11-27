"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { primaryNav, secondaryNav } from "@/components/layout/nav-config";
import { cn } from "@/lib/utils";

export function AppSidebarNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-col gap-6">
      <Section label="Operations">
        <ul className="flex flex-col gap-0.5">
          {primaryNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors",
                    active
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="flex-1">{item.title}</span>
                  {item.planned ? (
                    <Badge variant="outline" className="text-[10px] font-normal">
                      Soon
                    </Badge>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section label="Resources">
        <ul className="flex flex-col gap-0.5">
          {secondaryNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors",
                    active
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="flex-1">{item.title}</span>
                  {item.planned ? (
                    <Badge variant="outline" className="text-[10px] font-normal">
                      Soon
                    </Badge>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>
    </nav>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="px-2.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      {children}
    </div>
  );
}