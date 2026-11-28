import type { z } from "zod";
import {
  compactStructuredRetryPromptForRecovery,
  getRecoveryAgentDefinition,
} from "@/lib/agents/recovery-definitions";
import { runStructuredJsonAgent } from "@/lib/llm/structured-output-agent";
import type { ToolContext } from "@/lib/tools/context";
import type { WorkflowBudgetState } from "@/lib/llm/budget";
import type { RecoveryAgentRole } from "@/lib/agents/recovery-schemas";

export async function runRecoveryStructuredAgent<T>(params: {
  role: RecoveryAgentRole;
  userPrompt: string;
  outputSchema: z.ZodType<T>;
  budget: WorkflowBudgetState;
  scenarioHint?: string;
  toolCtx: ToolContext;
  workflowRunId?: string;
}): Promise<{
  output: T;
  budget: WorkflowBudgetState;
  executionMode: "mock" | "live";
  model: string;
  correctiveRetriesAttempted: number;
}> {
  const def = getRecoveryAgentDefinition(params.role);
  const run = await runStructuredJsonAgent({
    agentRole: params.role,
    model: def.model,
    systemPrompt: def.systemPrompt,
    userPrompt: params.userPrompt,
    outputSchema: params.outputSchema,
    budget: params.budget,
    maxOutputTokens: def.maxOutputTokens,
    scenarioHint: params.scenarioHint ?? "recovery_demo",
    compactStructuredRetryPrompt: compactStructuredRetryPromptForRecovery(params.role),
    runtime: {
      client: params.toolCtx.client,
      demoSessionId: params.toolCtx.demoSessionId,
      workflowRunId: params.workflowRunId,
    },
  });

  return {
    output: run.output,
    budget: run.budget,
    executionMode: run.executionMode,
    model: run.model,
    correctiveRetriesAttempted: run.correctiveRetriesAttempted,
  };
}