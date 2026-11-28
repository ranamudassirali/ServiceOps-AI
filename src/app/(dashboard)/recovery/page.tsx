import { PageHeader } from "@/components/design-system/page-header";
import { RecoveryCenterClient } from "@/features/recovery/recovery-center-client";

export default function RecoveryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Recovery Center"
        description="Report disruptions, analyze impact, compare strategies, validate with the supervisor, and apply recovery after human approval."
      />
      <RecoveryCenterClient />
    </div>
  );
}