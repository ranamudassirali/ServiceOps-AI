"use client";

import { useParams } from "next/navigation";

import { CustomerAppointmentDetailClient } from "@/features/customer-portal/customer-appointment-detail-client";

export function CustomerAppointmentDetailPageClient() {
  const params = useParams();
  const raw = params?.appointmentId;
  const appointmentId = typeof raw === "string" ? raw : Array.isArray(raw) ? (raw[0] ?? "") : "";

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Appointment details</h1>
      {appointmentId ? (
        <CustomerAppointmentDetailClient appointmentId={appointmentId} />
      ) : (
        <p className="text-sm text-muted-foreground">Invalid appointment reference.</p>
      )}
    </section>
  );
}