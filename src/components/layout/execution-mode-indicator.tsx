"use client";

import { useEffect, useState } from "react";

import { ExecutionModeBadge } from "@/components/design-system/execution-mode-badge";

type DemoUiConfig = {
  executionMode: string;
  llmLiveEnabled: boolean;
  workspaceName: string;
};

export function ExecutionModeIndicator() {
  const [config, setConfig] = useState<DemoUiConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/config/demo-ui")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setConfig(data);
      })
      .catch(() => {
        if (!cancelled) setConfig({ executionMode: "mock", llmLiveEnabled: false, workspaceName: "Texas Comfort HVAC" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!config) return null;

  return (
    <div className="hidden items-center gap-2 lg:flex">
      <span className="text-xs text-muted-foreground">{config.workspaceName}</span>
      <ExecutionModeBadge mode={config.executionMode} liveEnabled={config.llmLiveEnabled} />
    </div>
  );
}