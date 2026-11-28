import { NextResponse } from "next/server";

import { getServerEnv } from "@/lib/env";
import { WORKSPACE_NAME } from "@/components/layout/nav-config";

export async function GET() {
  const env = getServerEnv();
  return NextResponse.json({
    workspaceName: WORKSPACE_NAME,
    executionMode: env.LLM_EXECUTION_MODE,
    llmLiveEnabled: env.LLM_LIVE_ENABLED,
    agentMode: env.AGENT_MODE,
  });
}