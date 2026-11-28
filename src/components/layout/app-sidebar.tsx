import Link from "next/link";
import { Sparkles } from "lucide-react";

import { AppSidebarNav } from "@/components/layout/app-sidebar-nav";
import { WORKSPACE_NAME } from "@/components/layout/nav-config";

export function AppSidebar() {
  return (
    <aside className="hidden w-64 shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex lg:flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
        <LogoMark />
        <div className="min-w-0">
          <Link href="/overview" className="block truncate text-sm font-semibold tracking-tight">
            ServiceOps AI
          </Link>
          <p className="truncate text-xs text-sidebar-foreground/70">{WORKSPACE_NAME}</p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        <AppSidebarNav variant="sidebar" />
      </div>
      <p className="border-t border-sidebar-border px-4 py-3 text-[11px] leading-relaxed text-sidebar-foreground/60">
        Synthetic demo workspace. Session-scoped data only.
      </p>
    </aside>
  );
}

function LogoMark() {
  return (
    <div
      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground"
      aria-hidden
    >
      <Sparkles className="size-4" />
    </div>
  );
}