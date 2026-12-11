import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";

export type LlmExecutionMode = "mock" | "live";

export type LlmUsageRecord = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Present only when provider returns confirmed cost metadata. */
  providerCostUsd?: number;
  estimated?: boolean;
};

export type ProviderCompletionRequest = {
  model: string;
  messages: ChatCompletionMessageParam[];
  tools?: ChatCompletionTool[];
  maxOutputTokens: number;
  temperature?: number;
  responseJsonSchema?: Record<string, unknown>;
};

export type ProviderCompletionResult = {
  executionMode: LlmExecutionMode;
  model: string;
  message: {
    role: "assistant";
    content: string | null;
    tool_calls?: Array<{
      id: string;
      type: "function";
      function: { name: string; arguments: string };
    }>;
  };
  usage?: LlmUsageRecord;
  finishReason: string;
  simulated?: boolean;
};

export type ProviderErrorCode =
  | "RATE_LIMITED"
  | "BUDGET_EXCEEDED"
  | "LIVE_DISABLED"
  | "PROVIDER_ERROR"
  | "TIMEOUT";

export class ProviderError extends Error {
  constructor(
    public readonly code: ProviderErrorCode,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export const WORKFLOW_LLM_LIMITS = {
  /** Live booking: planner + intake/triage tool loops + supervisor validation can exceed 10 provider calls. */
  maxRequestsPerWorkflow: 14,
  maxReplanAttempts: 2,
  maxCustomerRequestChars: 2000,
  maxToolIterationsPerAgent: 6,
  maxProviderRetries: 1,
  maxStructuredOutputCorrectiveRetries: 1,
  globalRequestsPerMinute: 50,
  maxConcurrentProviderRequests: 3,
  providerLeaseSeconds: 120,
  plannerMaxOutputTokens: 512,
  intakeMaxOutputTokens: 640,
  triageMaxOutputTokens: 640,
  supervisorMaxOutputTokens: 896,
  recoveryImpactMaxOutputTokens: 320,
  recoveryPlannerMaxOutputTokens: 512,
  recoverySupervisorMaxOutputTokens: 384,
} as const;