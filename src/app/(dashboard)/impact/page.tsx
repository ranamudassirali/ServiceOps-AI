import { PageHeader } from "@/components/design-system/page-header";
import { BusinessImpactClient } from "@/features/impact/business-impact-client";

export default function BusinessImpactPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Impact"
        description="Operational analytics grounded in recovery plan assignments. Metrics reflect scheduled booking value, not collected revenue."
      />
      <BusinessImpactClient />
    </div>
  );
}