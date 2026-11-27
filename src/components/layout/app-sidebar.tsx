import { AppSidebarNav } from "@/components/layout/app-sidebar-nav";
import { Separator } from "@/components/ui/separator";

export function AppSidebar() {
  return (
    <aside className="hidden w-60 shrink-0 border-r border-border bg-card lg:flex lg:flex-col">
      <div className="flex h-14 items-center border-b border-border px-4">
        <div>
          <p className="text-sm font-semibold tracking-tight">Console</p>
          <p className="text-xs text-muted-foreground">Phase 1 shell</p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        <AppSidebarNav />
      </div>
      <div className="p-4">
        <Separator className="mb-3" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Synthetic demo data only. Multi-agent workflows arrive in Phase 2+.
        </p>
      </div>
    </aside>
  );
}