import { ServiceDeskClient } from "@/features/service-desk/service-desk-client";

export default function ServiceDeskPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">AI Service Desk</h1>
        <p className="text-sm text-muted-foreground">
          Booking preparation workflow — mock mode by default (no LiteLLM credits during development).
        </p>
      </header>
      <ServiceDeskClient />
    </div>
  );
}