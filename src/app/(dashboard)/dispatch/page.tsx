import { PageHeader } from "@/components/design-system/page-header";
import { DispatchBoardClient } from "@/features/dispatch/dispatch-board-client";

export default function DispatchPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dispatch Board"
        description="Technician schedule for Texas Comfort HVAC. Times display in America/Chicago; data is scoped to your demo session."
      />
      <DispatchBoardClient />
    </div>
  );
}