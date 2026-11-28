import { BusinessImpactClient } from "@/features/impact/business-impact-client";

export default function ImpactPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Business Impact</h1>
        <p className="text-sm text-muted-foreground">Recovery KPIs tied to persisted plan and execution evidence.</p>
      </header>
      <BusinessImpactClient />
    </div>
  );
}