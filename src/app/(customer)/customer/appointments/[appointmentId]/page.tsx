import type { Metadata } from "next";
import { Suspense } from "react";

import { CustomerAppointmentDetailPageClient } from "@/features/customer-portal/customer-appointment-detail-page-client";

export const metadata: Metadata = {
  title: "Appointment Details",
};

export default function CustomerAppointmentDetailPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading appointment…</p>}>
      <CustomerAppointmentDetailPageClient />
    </Suspense>
  );
}