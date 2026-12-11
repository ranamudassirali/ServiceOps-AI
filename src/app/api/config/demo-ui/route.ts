import { NextResponse } from "next/server";

import { getServerEnv } from "@/lib/env";
import { WORKSPACE_NAME } from "@/components/layout/nav-config";
import { assessLiveConfigurationReadiness, LIVE_CONFIG_USER_MESSAGE } from "@/lib/llm/live-config-readiness";

export async function GET() {
  const env = getServerEnv();
  const liveReadiness = assessLiveConfigurationReadiness();
  return NextResponse.json({
    workspaceName: WORKSPACE_NAME,
    executionMode: env.LLM_EXECUTION_MODE,
    llmLiveEnabled: env.LLM_LIVE_ENABLED,
    agentMode: env.AGENT_MODE,
    liveConfigReady: liveReadiness.liveConfigReady,
    liveConfigWarning: liveReadiness.liveModeRequested && !liveReadiness.liveConfigReady ? LIVE_CONFIG_USER_MESSAGE : null,
  });
}