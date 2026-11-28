import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Bell,
  CalendarDays,
  ClipboardCheck,
  Gauge,
  LayoutDashboard,
  LifeBuoy,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
};

export type NavSection = {
  label: string;
  items: NavItem[];
};

export const workspaceNav: NavSection = {
  label: "Workspace",
  items: [
    {
      title: "Overview",
      href: "/overview",
      icon: LayoutDashboard,
      description: "Operational command center",
    },
    {
      title: "AI Service Desk",
      href: "/service-desk",
      icon: LifeBuoy,
      description: "AI-assisted booking workspace",
    },
    {
      title: "Dispatch Board",
      href: "/dispatch",
      icon: CalendarDays,
      description: "Technician schedule",
    },
  ],
};

export const intelligenceNav: NavSection = {
  label: "Intelligence",
  items: [
    {
      title: "Recovery Center",
      href: "/recovery",
      icon: RotateCcw,
      description: "Disruption impact and recovery",
    },
    {
      title: "Agent Mission Control",
      href: "/mission-control",
      icon: Activity,
      description: "Workflow observability",
    },
    {
      title: "Business Impact",
      href: "/impact",
      icon: TrendingUp,
      description: "Recovery analytics",
    },
  ],
};

export const operationsNav: NavSection = {
  label: "Operations",
  items: [
    {
      title: "Approval Center",
      href: "/approvals",
      icon: ClipboardCheck,
      description: "Human approval inbox",
    },
    {
      title: "Notifications",
      href: "/notifications",
      icon: Bell,
      description: "Simulated comms outbox",
    },
  ],
};

export const resourcesNav: NavSection = {
  label: "Resources",
  items: [
    {
      title: "How It Works",
      href: "/how-it-works",
      icon: Gauge,
      description: "Architecture for judges",
    },
    {
      title: "Security",
      href: "/security",
      icon: ShieldCheck,
      description: "Demo isolation and trust",
    },
  ],
};

export const navSections: NavSection[] = [workspaceNav, intelligenceNav, operationsNav, resourcesNav];

/** @deprecated Use navSections — kept for tests referencing flat nav */
export const primaryNav = [...workspaceNav.items, ...intelligenceNav.items.slice(0, 2), ...operationsNav.items.slice(0, 1)];
export const secondaryNav = [...intelligenceNav.items.slice(2), ...operationsNav.items.slice(1), ...resourcesNav.items];

export const WORKSPACE_NAME = "Texas Comfort HVAC";