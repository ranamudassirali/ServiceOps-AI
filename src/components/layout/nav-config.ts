import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Bell,
  CalendarDays,
  ClipboardCheck,
  Gauge,
  LayoutDashboard,
  LifeBuoy,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
  /** Shown in the shell when the route is not implemented yet. */
  planned?: boolean;
};

export const primaryNav: NavItem[] = [
  {
    title: "Overview",
    href: "/overview",
    icon: LayoutDashboard,
    description: "Operations snapshot and demo session status",
  },
  {
    title: "AI Service Desk",
    href: "/service-desk",
    icon: LifeBuoy,
    description: "Customer intake and triage (planned)",
    planned: true,
  },
  {
    title: "Mission Control",
    href: "/mission-control",
    icon: Activity,
    description: "Live agent runs and tool execution (planned)",
    planned: true,
  },
  {
    title: "Dispatch Board",
    href: "/dispatch",
    icon: CalendarDays,
    description: "Technicians, slots, and assignments (planned)",
    planned: true,
  },
  {
    title: "Recovery Center",
    href: "/recovery",
    icon: Sparkles,
    description: "Disruption impact and recovery workflows (planned)",
    planned: true,
  },
  {
    title: "Approval Center",
    href: "/approvals",
    icon: ClipboardCheck,
    description: "Human-in-the-loop decisions (planned)",
    planned: true,
  },
  {
    title: "Business Impact",
    href: "/impact",
    icon: TrendingUp,
    description: "Revenue and SLA risk signals (planned)",
    planned: true,
  },
];

export const secondaryNav: NavItem[] = [
  {
    title: "How It Works",
    href: "/how-it-works",
    icon: Gauge,
    description: "Agent architecture for judges and operators",
  },
  {
    title: "Security",
    href: "/security",
    icon: ShieldCheck,
    description: "Data handling and demo isolation",
    planned: true,
  },
  {
    title: "Notifications",
    href: "/notifications",
    icon: Bell,
    description: "Customer and internal comms log (planned)",
    planned: true,
  },
];