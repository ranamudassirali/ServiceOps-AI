import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { z } from "zod";
import { completeLlm, type LlmProviderContext } from "@/lib/llm/provider";
import {
  assertRequestBudget,
  recordProviderRequest,
  type WorkflowBudgetState,
} from "@/lib/llm/budget";
import { parseStructuredJson } from "@/lib/llm/structured-parse";
import {
  AgentParseError,
  userMessageForParseCategory,
  type LlmParseDiagnostics,
} from "@/lib/llm/parse-diagnostics";
import { WORKFLOW_LLM_LIMITS, type LlmUsageRecord } from "@/lib/llm/types";

const CORRECTIVE_PROMPT =
  "Your previous reply was not valid JSON. Respond with ONLY one JSON object matching the required schema. No markdown, no commentary.";

export type StructuredJsonAgentResult<T> = {
  output: T;
  budget: WorkflowBudgetState;
  executionMode: "mock" | "live";
  model: string;
  correctiveRetriesAttempted: number;
};

export async function runStructuredJsonAgent<T>(params: {
  agentRole: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  outputSchema: z.ZodType<T>;
  budget: WorkflowBudgetState;
  maxOutputTokens: number;
  scenarioHint?: string;
  compactStructuredRetryPrompt?: string;
  runtime?: {
    client: import("@/lib/db/client").DatabaseClient;
    demoSessionId: string;
    workflowRunId?: string;
  };
}): Promise<StructuredJsonAgentResult<T>> {
  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: params.systemPrompt },
    { role: "user", content: params.userPrompt },
  ];

  let budget = params.budget;
  let executionMode: "mock" | "live" = "mock";
  let correctiveRetries = 0;
  let lastModel = params.model;

  for (let attempt = 0; attempt < 1 + WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries; attempt += 1) {
    assertRequestBudget(budget);
    const completion = await completeLlm(
      {
        agentRole: params.agentRole,
        scenarioHint: params.scenarioHint,
        runtime: params.runtime
          ? {
              client: params.runtime.client,
              demoSessionId: params.runtime.demoSessionId,
              workflowRunId: params.runtime.workflowRunId,
              idempotencyScope:
                params.runtime.workflowRunId != null
                  ? `${params.runtime.workflowRunId}:${params.agentRole}:${attempt}`
                  : undefined,
            }
          : undefined,
      } satisfies LlmProviderContext,
      {
        model: params.model,
        messages,
        maxOutputTokens: params.maxOutputTokens,
      },
    );

    budget = recordProviderRequest(budget, completion.usage);
    executionMode = completion.executionMode;
    lastModel = completion.model;
    const lastUsage = completion.usage;

    const text = completion.message.content?.trim() ?? "";
    if (!text) {
      const canCorrect = executionMode === "live" && correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({ role: "assistant", content: completion.message.content });
        messages.push({
          role: "user",
          content: params.compactStructuredRetryPrompt ?? CORRECTIVE_PROMPT,
        });
        continue;
      }
      throwStructuredParseError({
        agentRole: params.agentRole,
        model: lastModel,
        executionMode,
        finishReason: completion.finishReason,
        usage: lastUsage,
        category: "EMPTY_OUTPUT",
        message: "Empty assistant content",
        responseLength: 0,
        correctiveRetriesAttempted: correctiveRetries,
        configuredMaxOutputTokens: params.maxOutputTokens,
      });
    }

    if (completion.finishReason === "length") {
      const canCorrect = executionMode === "live" && correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({ role: "assistant", content: completion.message.content });
        messages.push({
          role: "user",
          content: params.compactStructuredRetryPrompt ?? CORRECTIVE_PROMPT,
        });
        continue;
      }
      throwStructuredParseError({
        agentRole: params.agentRole,
        model: lastModel,
        executionMode,
        finishReason: completion.finishReason,
        usage: lastUsage,
        category: "TRUNCATED_JSON",
        message: "Provider finished due to token limit",
        responseLength: text.length,
        correctiveRetriesAttempted: correctiveRetries,
        configuredMaxOutputTokens: params.maxOutputTokens,
      });
    }

    const structured = parseStructuredJson(text);
    if (!structured.ok) {
      const canCorrect = executionMode === "live" && correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({ role: "assistant", content: completion.message.content });
        messages.push({
          role: "user",
          content: params.compactStructuredRetryPrompt ?? CORRECTIVE_PROMPT,
        });
        continue;
      }
      throwStructuredParseError({
        agentRole: params.agentRole,
        model: lastModel,
        executionMode,
        finishReason: completion.finishReason,
        usage: lastUsage,
        category: structured.category,
        message: structured.message,
        responseLength: structured.candidateLength,
        correctiveRetriesAttempted: correctiveRetries,
        configuredMaxOutputTokens: params.maxOutputTokens,
      });
    }

    const parsed = params.outputSchema.safeParse(structured.value);
    if (!parsed.success) {
      const canCorrect = executionMode === "live" && correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({ role: "assistant", content: completion.message.content });
        messages.push({
          role: "user",
          content: `${params.compactStructuredRetryPrompt ?? CORRECTIVE_PROMPT} Validation errors: ${parsed.error.message}`,
        });
        continue;
      }
      throwStructuredParseError({
        agentRole: params.agentRole,
        model: lastModel,
        executionMode,
        finishReason: completion.finishReason,
        usage: lastUsage,
        category: "SCHEMA_INVALID",
        message: parsed.error.message,
        responseLength: structured.candidateLength,
        correctiveRetriesAttempted: correctiveRetries,
        configuredMaxOutputTokens: params.maxOutputTokens,
      });
    }

    return {
      output: parsed.data,
      budget,
      executionMode,
      model: lastModel,
      correctiveRetriesAttempted: correctiveRetries,
    };
  }

  throw new Error(`STRUCTURED_OUTPUT_EXCEEDED:${params.agentRole}`);
}

function throwStructuredParseError(params: {
  agentRole: string;
  model: string;
  executionMode: "mock" | "live";
  finishReason?: string;
  usage?: LlmUsageRecord;
  category: LlmParseDiagnostics["category"];
  message: string;
  responseLength: number;
  correctiveRetriesAttempted?: number;
  configuredMaxOutputTokens?: number;
}): never {
  const diagnostics: LlmParseDiagnostics = {
    agent: params.agentRole,
    model: params.model,
    executionMode: params.executionMode,
    responseLength: params.responseLength,
    finishReason: params.finishReason,
    tokenUsage: params.usage
      ? {
          totalTokens: params.usage.totalTokens,
          completionTokens: params.usage.completionTokens,
          promptTokens: params.usage.promptTokens,
        }
      : undefined,
    parsingStage: "agent_structured_output",
    category: params.category,
    parserMessage: params.message,
    correctiveRetriesAttempted: params.correctiveRetriesAttempted,
    configuredMaxOutputTokens: params.configuredMaxOutputTokens,
  };
  throw new AgentParseError(diagnostics, userMessageForParseCategory(params.category));
}