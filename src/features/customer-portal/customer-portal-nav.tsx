"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/customer", label: "Book a Service", match: (path: string) => path === "/customer" },
  {
    href: "/customer/appointments",
    label: "My Appointments",
    match: (path: string) => path.startsWith("/customer/appointments"),
  },
] as const;

export function CustomerPortalNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Customer portal" className="flex flex-wrap gap-2">
      {LINKS.map((link) => {
        const active = link.match(pathname);
        return (
          <Link
            key={link.href}
            href={link.href}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition",
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "border border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
            aria-current={active ? "page" : undefined}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}