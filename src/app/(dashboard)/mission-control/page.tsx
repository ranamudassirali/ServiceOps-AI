import { Suspense } from "react";

import { PageHeader } from "@/components/design-system/page-header";
import { LoadingSkeleton } from "@/components/design-system/loading-skeleton";
import { MissionControlClient } from "@/features/mission-control/mission-control-client";

export default function MissionControlPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Agent Mission Control"
        description="Workflow observability with agent summaries, tool evidence, supervisor outcomes, and execution mode from persisted runs."
      />
      <Suspense fallback={<LoadingSkeleton rows={4} />}>
        <MissionControlClient />
      </Suspense>
    </div>
  );
}