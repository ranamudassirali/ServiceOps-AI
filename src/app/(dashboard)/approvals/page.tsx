import { PageHeader } from "@/components/design-system/page-header";
import { ApprovalsClient } from "@/features/approvals/approvals-client";

export default function ApprovalsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Approval Center"
        description="Human-in-the-loop decisions persisted for this demo session. Workflow-specific validation still applies in Recovery Center and Service Desk."
      />
      <ApprovalsClient />
    </div>
  );
}