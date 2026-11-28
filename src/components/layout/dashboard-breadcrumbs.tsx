"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { navSections } from "@/components/layout/nav-config";

const titles = new Map(
  navSections.flatMap((section) => section.items.map((item) => [item.href, item.title] as const)),
);

export function DashboardBreadcrumbs() {
  const pathname = usePathname();
  const current = titles.get(pathname) ?? "Console";

  return (
    <nav aria-label="Breadcrumb" className="hidden items-center gap-2 text-sm text-muted-foreground md:flex">
      <Link href="/overview" className="hover:text-foreground">
        Workspace
      </Link>
      <span aria-hidden>/</span>
      <span className="font-medium text-foreground">{current}</span>
    </nav>
  );
}