"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { navSections } from "@/components/layout/nav-config";
import { cn } from "@/lib/utils";

export function AppSidebarNav({ variant = "sidebar" }: { variant?: "sidebar" | "sheet" }) {
  const pathname = usePathname();
  const isSidebar = variant === "sidebar";

  return (
    <nav className="flex flex-col gap-6">
      {navSections.map((section) => (
        <Section key={section.label} label={section.label} sidebar={isSidebar}>
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                      isSidebar
                        ? active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/80 hover:text-sidebar-accent-foreground"
                        : active
                          ? "bg-primary/10 font-medium text-primary"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                    aria-current={active ? "page" : undefined}
                    title={item.description}
                  >
                    <Icon className="size-4 shrink-0 opacity-90" aria-hidden />
                    <span className="flex-1 truncate">{item.title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      ))}
    </nav>
  );
}

function Section({
  label,
  children,
  sidebar,
}: {
  label: string;
  children: React.ReactNode;
  sidebar: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p
        className={cn(
          "px-2.5 text-[11px] font-semibold uppercase tracking-wider",
          sidebar ? "text-sidebar-foreground/50" : "text-muted-foreground",
        )}
      >
        {label}
      </p>
      {children}
    </div>
  );
}