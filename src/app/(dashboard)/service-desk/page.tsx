import { PageHeader } from "@/components/design-system/page-header";
import { ServiceDeskClient } from "@/features/service-desk/service-desk-client";

export default function ServiceDeskPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Service Desk"
        description="AI-assisted booking preparation with supervisor validation and transactional confirmation. Mock LLM by default during development."
      />
      <ServiceDeskClient />
    </div>
  );
}