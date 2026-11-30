import { Suspense } from "react";

import { PageHeader } from "@/components/design-system/page-header";
import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { BusinessImpactClient } from "@/features/impact/business-impact-client";

export default function BusinessImpactPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Impact"
        description="Operational analytics grounded in recovery plan assignments. Metrics reflect scheduled booking value, not collected revenue."
      />
      <Suspense fallback={<LoadingSkeleton rows={4} />}>
        <BusinessImpactClient />
      </Suspense>
    </div>
  );
}