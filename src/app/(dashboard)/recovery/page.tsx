import { RecoveryCenterClient } from "@/features/recovery/recovery-center-client";

export default function RecoveryPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Recovery Center</h1>
        <p className="text-sm text-muted-foreground">Autonomous disruption intake, strategy comparison, and approval gates.</p>
      </header>
      <RecoveryCenterClient />
    </div>
  );
}