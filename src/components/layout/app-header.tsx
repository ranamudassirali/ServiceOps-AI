import Link from "next/link";
import { Menu } from "lucide-react";

import { AppSidebarNav } from "@/components/layout/app-sidebar-nav";
import { buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="flex h-14 items-center gap-3 px-4 lg:px-6">
        <Sheet>
          <SheetTrigger
            className={cn(
              buttonVariants({ variant: "outline", size: "icon-sm" }),
              "lg:hidden"
            )}
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </SheetTrigger>
          <SheetContent side="left" className="w-72 p-0">
            <SheetHeader className="border-b border-border px-4 py-4 text-left">
              <SheetTitle className="text-base font-semibold tracking-tight">
                ServiceOps AI
              </SheetTitle>
            </SheetHeader>
            <div className="p-3">
              <AppSidebarNav />
            </div>
          </SheetContent>
        </Sheet>

        <Link href="/overview" className="font-semibold tracking-tight text-foreground">
          ServiceOps AI
        </Link>

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground md:inline">
            Agentic operations command center
          </span>
          <Link href="/" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            Product home
          </Link>
        </div>
      </div>
    </header>
  );
}