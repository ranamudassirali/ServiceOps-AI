import Link from "next/link";
import { Menu } from "lucide-react";

import { AppSidebarNav } from "@/components/layout/app-sidebar-nav";
import { DashboardBreadcrumbs } from "@/components/layout/dashboard-breadcrumbs";
import { ExecutionModeIndicator } from "@/components/layout/execution-mode-indicator";
import { buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { WORKSPACE_NAME } from "@/components/layout/nav-config";
import { cn } from "@/lib/utils";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/85">
      <div className="flex h-14 items-center gap-3 px-4 lg:px-5">
        <Sheet>
          <SheetTrigger
            className={cn(buttonVariants({ variant: "outline", size: "icon-sm" }), "lg:hidden")}
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </SheetTrigger>
          <SheetContent side="left" className="w-72 border-border p-0">
            <SheetHeader className="border-b border-border px-4 py-4 text-left">
              <SheetTitle className="text-base font-semibold tracking-tight">ServiceOps AI</SheetTitle>
              <p className="text-xs text-muted-foreground">{WORKSPACE_NAME}</p>
            </SheetHeader>
            <div className="p-3">
              <AppSidebarNav variant="sheet" />
            </div>
          </SheetContent>
        </Sheet>

        <DashboardBreadcrumbs />

        <div className="ml-auto flex items-center gap-2">
          <ExecutionModeIndicator />
          <Link href="/" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden sm:inline-flex")}>
            Product home
          </Link>
        </div>
      </div>
    </header>
  );
}