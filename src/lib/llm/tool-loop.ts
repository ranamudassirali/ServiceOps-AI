import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { z } from "zod";
import type { ToolContext } from "@/lib/tools/context";
import type { BookingAgentRole } from "@/lib/agents/schemas";
import {
  buildCachedToolResultPayload,
  duplicateToolCallNudgeMessage,
  findPriorSuccessfulToolAudit,
  repeatedIdenticalToolCallCount,
  shouldForceStructuredOnlyTurn,
  structuredOutputNudgeMessage,
} from "@/lib/llm/agent-tool-loop-bounds";
import { compactStructuredRetryPrompt, getBookingAgentDefinition } from "@/lib/agents/definitions";
import { executeAgentTool, toolsForAgent, type ToolExecutionAudit } from "@/lib/agents/tool-bridge";
import { completeLlm, type LlmProviderContext } from "@/lib/llm/provider";
import { WORKFLOW_LLM_LIMITS, type LlmUsageRecord } from "@/lib/llm/types";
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

export type AgentRunResult<T> = {
  output: T;
  budget: WorkflowBudgetState;
  toolAudits: ToolExecutionAudit[];
  executionMode: "mock" | "live";
  model: string;
  iterations: number;
};

const CORRECTIVE_PROMPT =
  "Your previous reply was not valid JSON. Respond with ONLY one JSON object matching the required schema. No markdown, no commentary.";

export async function runAgentToolLoop<T>(params: {
  role: BookingAgentRole;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  outputSchema: z.ZodType<T>;
  toolCtx: ToolContext;
  workflowRunId?: string;
  budget: WorkflowBudgetState;
  scenarioHint?: string;
  maxOutputTokens: number;
}): Promise<AgentRunResult<T>> {
  const tools = toolsForAgent(params.role);
  const providerTools = tools.length > 0 ? tools : undefined;
  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: params.systemPrompt },
    { role: "user", content: params.userPrompt },
  ];

  let budget = params.budget;
  const toolAudits: ToolExecutionAudit[] = [];
  let executionMode: "mock" | "live" = "mock";
  let iterations = 0;
  let correctiveRetries = 0;
  let structuredNudgeSent = false;

  for (let i = 0; i < WORKFLOW_LLM_LIMITS.maxToolIterationsPerAgent; i += 1) {
    iterations += 1;
    assertRequestBudget(budget);

    const forceStructuredOnly = shouldForceStructuredOnlyTurn(params.role, i, params.userPrompt, toolAudits);

    if (forceStructuredOnly && !structuredNudgeSent) {
      structuredNudgeSent = true;
      messages.push({ role: "user", content: structuredOutputNudgeMessage(params.role) });
    }

    /** Bedrock requires `tools` when message history contains tool_calls/results (see provider-request-normalize). */
    const toolsThisTurn = providerTools;

    let completion;
    let lastUsage: LlmUsageRecord | undefined;
    let retries = 0;
    while (true) {
      try {
        completion = await completeLlm(
          {
            agentRole: params.role,
            scenarioHint: params.scenarioHint,
            runtime: {
              client: params.toolCtx.client,
              demoSessionId: params.toolCtx.demoSessionId,
              workflowRunId: params.workflowRunId,
              idempotencyScope:
                params.workflowRunId != null
                  ? `${params.workflowRunId}:${params.role}:${iterations}:${retries}`
                  : undefined,
            },
          } satisfies LlmProviderContext,
          {
            model: params.model,
            messages,
            tools: toolsThisTurn,
            maxOutputTokens: params.maxOutputTokens,
          },
        );
        lastUsage = completion.usage;
        break;
      } catch (err) {
        if (retries < WORKFLOW_LLM_LIMITS.maxProviderRetries && isRetryable(err)) {
          retries += 1;
          budget = recordProviderRequest(budget, lastUsage);
          continue;
        }
        throw err;
      }
    }

    budget = recordProviderRequest(budget, lastUsage);
    executionMode = completion.executionMode;

    const assistantMsg = completion.message;
    messages.push({
      role: "assistant",
      content: assistantMsg.content,
      tool_calls: assistantMsg.tool_calls,
    });

    if (assistantMsg.tool_calls?.length) {
      for (const tc of assistantMsg.tool_calls) {
        const priorOk = findPriorSuccessfulToolAudit(toolAudits, tc.function.name, tc.function.arguments);
        const repeatCount = repeatedIdenticalToolCallCount(toolAudits, tc.function.name, tc.function.arguments);

        if (priorOk) {
          if (repeatCount >= 1) {
            messages.push({
              role: "user",
              content: duplicateToolCallNudgeMessage(tc.function.name),
            });
          }
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(buildCachedToolResultPayload(priorOk)),
          });
          continue;
        }

        if (forceStructuredOnly) {
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify({
              ok: false,
              errors: [
                {
                  code: "STRUCTURED_OUTPUT_ONLY",
                  message:
                    "Tool calls are closed for this turn. Return only the final minified JSON object required by the schema.",
                },
              ],
            }),
          });
          continue;
        }

        const { toolResult, audit } = await executeAgentTool(
          params.role,
          tc.function.name,
          tc.function.arguments,
          params.toolCtx,
        );
        toolAudits.push(audit);
        if (audit.errorCode === "INVALID_JSON" || audit.errorCode === "TOOL_ARGS_PARSE") {
          throwToolArgsParseError({
            role: params.role,
            model: params.model,
            executionMode,
            finishReason: completion.finishReason,
            usage: lastUsage,
            rawLength: tc.function.arguments?.length ?? 0,
            message: "Tool arguments were not valid JSON",
          });
        }
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult),
        });

        if (repeatCount >= 1) {
          messages.push({
            role: "user",
            content: duplicateToolCallNudgeMessage(tc.function.name),
          });
        }
      }
      continue;
    }

    const text = assistantMsg.content?.trim() ?? "";
    if (!text) {
      throwStructuredParseError({
        role: params.role,
        model: params.model,
        executionMode,
        finishReason: completion.finishReason,
        usage: lastUsage,
        category: "EMPTY_OUTPUT",
        message: "Empty assistant content",
        responseLength: 0,
      });
    }

    if (completion.finishReason === "length") {
      const canCorrect =
        executionMode === "live" &&
        correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({ role: "user", content: compactStructuredRetryPrompt(params.role) });
        continue;
      }
      throwStructuredParseError({
        role: params.role,
        model: params.model,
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
      const canCorrect =
        executionMode === "live" &&
        correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({ role: "user", content: CORRECTIVE_PROMPT });
        continue;
      }
      throwStructuredParseError({
        role: params.role,
        model: params.model,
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
      const canCorrect =
        executionMode === "live" &&
        correctiveRetries < WORKFLOW_LLM_LIMITS.maxStructuredOutputCorrectiveRetries;
      if (canCorrect) {
        correctiveRetries += 1;
        messages.push({
          role: "user",
          content: `${CORRECTIVE_PROMPT} Validation errors: ${parsed.error.message}`,
        });
        continue;
      }
      throwStructuredParseError({
        role: params.role,
        model: params.model,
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
      toolAudits,
      executionMode,
      model: params.model,
      iterations,
    };
  }

  throw new Error(`AGENT_TOOL_LOOP_EXCEEDED:${params.role}`);
}

function throwStructuredParseError(params: {
  role: BookingAgentRole;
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
  const def = getBookingAgentDefinition(params.role);
  const diagnostics: LlmParseDiagnostics = {
    agent: params.role,
    model: params.model ?? def.model,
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
    configuredMaxOutputTokens: params.configuredMaxOutputTokens ?? def.maxOutputTokens,
  };
  throw new AgentParseError(diagnostics, userMessageForParseCategory(params.category));
}

function throwToolArgsParseError(params: {
  role: BookingAgentRole;
  model: string;
  executionMode: "mock" | "live";
  finishReason?: string;
  usage?: LlmUsageRecord;
  rawLength: number;
  message: string;
}): never {
  const diagnostics: LlmParseDiagnostics = {
    agent: params.role,
    model: params.model,
    executionMode: params.executionMode,
    responseLength: params.rawLength,
    finishReason: params.finishReason,
    parsingStage: "tool_call_arguments",
    category: "TOOL_ARGS_INVALID",
    parserMessage: params.message,
  };
  throw new AgentParseError(diagnostics, userMessageForParseCategory("TOOL_ARGS_INVALID"));
}

function isRetryable(err: unknown): boolean {
  return err instanceof Error && /retryable|timeout|503|502|504|rate/i.test(err.message);
}

/** @deprecated use parseStructuredJson — exported for tests */
export function parseAgentJson(text: string): unknown {
  const result = parseStructuredJson(text);
  if (!result.ok) {
    throw new Error(`AGENT_OUTPUT_NOT_JSON: ${result.message}`);
  }
  return result.value;
}