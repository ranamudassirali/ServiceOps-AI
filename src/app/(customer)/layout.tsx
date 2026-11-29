import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Phone } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { CustomerPortalNav } from "@/features/customer-portal/customer-portal-nav";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: {
    default: "Customer Portal",
    template: "%s · Texas Comfort HVAC",
  },
  description:
    "Texas Comfort HVAC customer self-service booking demo — synthetic data only.",
};

export default function CustomerPortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-sky-50/80 to-background">
      <header className="border-b border-border/80 bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between lg:max-w-4xl lg:px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Texas Comfort HVAC</p>
            <p className="text-lg font-semibold tracking-tight text-foreground">Customer service portal</p>
          </div>
          <div className="flex flex-col gap-3 sm:items-end">
            <Suspense
              fallback={
                <nav aria-label="Customer portal" className="flex flex-wrap gap-2">
                  <span className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground">
                    Book a Service
                  </span>
                  <span className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground">
                    My Appointments
                  </span>
                </nav>
              }
            >
              <CustomerPortalNav />
            </Suspense>
            <nav className="flex flex-wrap items-center gap-2 text-sm">
              <span className="hidden items-center gap-1.5 text-muted-foreground sm:inline-flex">
                <Phone className="size-3.5" aria-hidden />
                (555) 298-4200 demo
              </span>
              <Link
                href="/overview"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <ArrowLeft className="size-3.5" data-icon="inline-start" />
                Operations Console
              </Link>
            </nav>
          </div>
        </div>
      </header>

      <div className="border-b border-amber-200/80 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-950">
        <strong>Demo only.</strong> Synthetic identities and HVAC data — not a real customer login. Bookings share your
        demo workspace with the internal Dispatch Board.
      </div>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 lg:max-w-4xl lg:px-6">{children}</main>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        <p>© Demo · Texas Comfort HVAC · Dallas–Fort Worth service area</p>
        <p className="mt-1">
          Powered by{" "}
          <Link href="/" className="text-primary hover:underline">
            ServiceOps AI
          </Link>
        </p>
      </footer>
    </div>
  );
}