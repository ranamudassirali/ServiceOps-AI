export type ParseStage = "agent_structured_output" | "tool_call_arguments" | "provider_response";

export type ParseErrorCategory =
  | "EMPTY_OUTPUT"
  | "MALFORMED_JSON"
  | "TRUNCATED_JSON"
  | "SCHEMA_INVALID"
  | "TOOL_ARGS_INVALID"
  | "PROVIDER_ERROR";

export type LlmParseDiagnostics = {
  agent?: string;
  model?: string;
  executionMode?: "mock" | "live";
  responseLength?: number;
  finishReason?: string;
  tokenUsage?: { totalTokens?: number; completionTokens?: number; promptTokens?: number };
  parsingStage: ParseStage;
  category: ParseErrorCategory;
  parserMessage?: string;
  workflowRunId?: string;
  correctiveRetriesAttempted?: number;
  configuredMaxOutputTokens?: number;
};

export class AgentParseError extends Error {
  constructor(
    public readonly diagnostics: LlmParseDiagnostics,
    public readonly userMessage: string,
  ) {
    super(`${diagnostics.category}: ${diagnostics.parserMessage ?? "parse failed"}`);
    this.name = "AgentParseError";
  }
}

export function userMessageForParseCategory(category: ParseErrorCategory): string {
  switch (category) {
    case "EMPTY_OUTPUT":
      return "The agent returned an empty response. Please try again.";
    case "TRUNCATED_JSON":
      return "The agent response was cut off before it finished. Try a shorter request or retry.";
    case "MALFORMED_JSON":
      return "The agent returned malformed structured data. Please retry.";
    case "SCHEMA_INVALID":
      return "The agent response did not match the required booking format. Please retry.";
    case "TOOL_ARGS_INVALID":
      return "The agent proposed invalid tool inputs. The workflow stopped safely without executing tools.";
    case "PROVIDER_ERROR":
      return "The AI provider returned an unexpected response. Please retry shortly.";
    default:
      return "The workflow could not parse agent output. Please retry.";
  }
}