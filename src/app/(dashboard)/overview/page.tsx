import type { Metadata } from "next";

import { PageHeader } from "@/components/design-system/page-header";
import { OverviewClient } from "@/features/overview/overview-client";

export const metadata: Metadata = {
  title: "Overview",
};

export default function OverviewPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Operational command center for Texas Comfort HVAC. Metrics are loaded from your isolated demo session — never fabricated."
      />
      <OverviewClient />
    </div>
  );
}