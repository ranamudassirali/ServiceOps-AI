import type { Metadata } from "next";
import { Suspense } from "react";

import { CustomerAppointmentsClient } from "@/features/customer-portal/customer-appointments-client";

export const metadata: Metadata = {
  title: "My Appointments",
  description: "Track scheduled HVAC service visits for your demo customer profile.",
};

export default function CustomerAppointmentsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading appointments…</p>}>
      <CustomerAppointmentsClient />
    </Suspense>
  );
}