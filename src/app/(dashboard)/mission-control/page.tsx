import { MissionControlClient } from "@/features/mission-control/mission-control-client";

export default function MissionControlPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Agent Mission Control</h1>
        <p className="text-sm text-muted-foreground">
          Agent summaries, tool evidence, and supervisor validation from persisted workflow runs.
        </p>
      </header>
      <MissionControlClient />
    </div>
  );
}