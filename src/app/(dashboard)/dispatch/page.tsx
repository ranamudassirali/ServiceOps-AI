import { DispatchBoardClient } from "@/features/dispatch/dispatch-board-client";

export default function DispatchPage() {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">Dispatch Board</h1>
      <DispatchBoardClient />
    </div>
  );
}