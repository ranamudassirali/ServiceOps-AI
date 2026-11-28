import { PageHeader } from "@/components/design-system/page-header";
import { NotificationsClient } from "@/features/notifications/notifications-client";

export default function NotificationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Simulated customer and internal comms outbox tied to workflow execution."
      />
      <NotificationsClient />
    </div>
  );
}