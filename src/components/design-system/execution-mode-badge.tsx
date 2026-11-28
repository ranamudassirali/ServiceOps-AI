import { Badge } from "@/components/ui/badge";

export function ExecutionModeBadge({
  mode,
  liveEnabled,
}: {
  mode: "mock" | "live" | string;
  liveEnabled?: boolean;
}) {
  const isMock = mode !== "live";
  return (
    <Badge variant={isMock ? "secondary" : "default"} className="font-normal">
      {isMock ? "Mock execution" : "Live LLM"}
      {isMock && liveEnabled ? " (live available)" : ""}
    </Badge>
  );
}