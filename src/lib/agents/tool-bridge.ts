import { createHash } from "crypto";
import type { ChatCompletionTool } from "openai/resources/chat/completions";
import { toolRegistry, type ToolName, type RegisteredTool } from "@/lib/tools/registry";
import type { ToolContext, ToolResult } from "@/lib/tools/context";
import type { BookingAgentRole } from "@/lib/agents/schemas";
import { bookingAgentAllowlists, isToolAllowedForBookingAgent } from "@/lib/agents/allowlists";
import { zodToJsonSchema } from "@/lib/agents/zod-to-json-schema";
import { parseToolCallArguments } from "@/lib/llm/structured-parse";
import { normalizeAgentToolInput } from "@/lib/agents/tool-input-normalize";

export function toolsForAgent(role: BookingAgentRole): ChatCompletionTool[] {
  return bookingAgentAllowlists[role].map((name) => toOpenAiTool(toolRegistry[name]));
}

function toOpenAiTool(tool: RegisteredTool): ChatCompletionTool {
  const schema = zodToJsonSchema(tool.inputSchema);
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: schema,
    },
  };
}

export type ToolInvocationMeta = {
  invokedBy: BookingAgentRole | "orchestrator";
  phase: string;
};

export type ToolExecutionAudit = {
  toolName: ToolName;
  success: boolean;
  durationMs: number;
  inputHash: string;
  inputJson: Record<string, unknown>;
  resultJson: unknown;
  errorCode?: string;
  invokedBy?: ToolInvocationMeta["invokedBy"];
  phase?: string;
};

export async function runRegisteredTool(
  name: ToolName,
  input: unknown,
  ctx: ToolContext,
  meta: ToolInvocationMeta,
): Promise<{ toolResult: ToolResult<unknown>; audit: ToolExecutionAudit }> {
  const start = Date.now();
  const tool = toolRegistry[name];

  const validated = tool.inputSchema.safeParse(input);
  if (!validated.success) {
    const raw = JSON.stringify(input);
    return {
      toolResult: { ok: false, errors: [{ code: "INVALID_INPUT", message: validated.error.message }] },
      audit: {
        toolName: name,
        success: false,
        durationMs: Date.now() - start,
        inputHash: hashInput(raw),
        inputJson: asRecord(input),
        resultJson: { error: "INVALID_INPUT" },
        errorCode: "INVALID_INPUT",
        invokedBy: meta.invokedBy,
        phase: meta.phase,
      },
    };
  }

  if (tool.operation === "write" || tool.requiresHumanApproval) {
    const raw = JSON.stringify(input);
    return {
      toolResult: {
        ok: false,
        errors: [{ code: "WRITE_TOOL_BLOCKED", message: `${name} blocked in booking preparation` }],
      },
      audit: {
        toolName: name,
        success: false,
        durationMs: Date.now() - start,
        inputHash: hashInput(raw),
        inputJson: asRecord(validated.data),
        resultJson: { error: "WRITE_TOOL_BLOCKED" },
        errorCode: "WRITE_TOOL_BLOCKED",
        invokedBy: meta.invokedBy,
        phase: meta.phase,
      },
    };
  }

  const result = await tool.execute(ctx, validated.data);
  const durationMs = Date.now() - start;
  const raw = JSON.stringify(validated.data);

  return {
    toolResult: result,
    audit: {
      toolName: name,
      success: result.ok,
      durationMs,
      inputHash: hashInput(raw),
      inputJson: asRecord(validated.data),
      resultJson: result.ok ? result.data : result.errors,
      errorCode: result.ok ? undefined : result.errors[0]?.code,
      invokedBy: meta.invokedBy,
      phase: meta.phase,
    },
  };
}

const orchestratorAllowlist: ToolName[] = [
  "findCustomer",
  "listServiceCatalog",
  "getServiceDetails",
  "calculateServiceQuote",
  "getAvailableSlots",
  "getEligibleTechnicians",
  "rankEligibleTechnicians",
  "validateBooking",
  "validateServiceArea",
];

export function isOrchestratorToolAllowed(name: ToolName): boolean {
  return orchestratorAllowlist.includes(name);
}

export async function runOrchestratorTool(
  name: ToolName,
  input: unknown,
  ctx: ToolContext,
  phase: string,
): Promise<{ toolResult: ToolResult<unknown>; audit: ToolExecutionAudit }> {
  if (!isOrchestratorToolAllowed(name)) {
    const raw = JSON.stringify(input);
    return {
      toolResult: { ok: false, errors: [{ code: "TOOL_NOT_ALLOWED", message: `${name} not allowed for orchestrator` }] },
      audit: {
        toolName: name,
        success: false,
        durationMs: 0,
        inputHash: hashInput(raw),
        inputJson: asRecord(input),
        resultJson: { error: "TOOL_NOT_ALLOWED" },
        errorCode: "TOOL_NOT_ALLOWED",
        invokedBy: "orchestrator",
        phase,
      },
    };
  }
  return runRegisteredTool(name, input, ctx, { invokedBy: "orchestrator", phase });
}

export async function executeAgentTool(
  role: BookingAgentRole,
  toolName: string,
  rawArgs: string,
  ctx: ToolContext,
  phase = "agent",
): Promise<{ toolResult: ToolResult<unknown>; audit: ToolExecutionAudit }> {
  const start = Date.now();

  if (!(toolName in toolRegistry)) {
    return {
      toolResult: { ok: false, errors: [{ code: "UNKNOWN_TOOL", message: `Unknown tool: ${toolName}` }] },
      audit: {
        toolName: toolName as ToolName,
        success: false,
        durationMs: Date.now() - start,
        inputHash: hashInput(rawArgs),
        inputJson: { raw: rawArgs },
        resultJson: { error: "UNKNOWN_TOOL" },
        errorCode: "UNKNOWN_TOOL",
      },
    };
  }

  const name = toolName as ToolName;
  if (!isToolAllowedForBookingAgent(role, name)) {
    return {
      toolResult: { ok: false, errors: [{ code: "TOOL_NOT_ALLOWED", message: `${toolName} not allowed for ${role}` }] },
      audit: {
        toolName: name,
        success: false,
        durationMs: Date.now() - start,
        inputHash: hashInput(rawArgs),
        inputJson: { raw: rawArgs },
        resultJson: { error: "TOOL_NOT_ALLOWED" },
        errorCode: "TOOL_NOT_ALLOWED",
      },
    };
  }

  const tool = toolRegistry[name];
  if (tool.operation === "write" || tool.requiresHumanApproval) {
    return {
      toolResult: {
        ok: false,
        errors: [{ code: "WRITE_TOOL_BLOCKED", message: `${toolName} blocked in booking preparation` }],
      },
      audit: {
        toolName: name,
        success: false,
        durationMs: Date.now() - start,
        inputHash: hashInput(rawArgs),
        inputJson: safeParseJson(rawArgs),
        resultJson: { error: "WRITE_TOOL_BLOCKED" },
        errorCode: "WRITE_TOOL_BLOCKED",
      },
    };
  }

  const argsParse = parseToolCallArguments(rawArgs);
  if (!argsParse.ok) {
    return {
      toolResult: { ok: false, errors: [{ code: "INVALID_JSON", message: "Tool arguments must be JSON." }] },
      audit: {
        toolName: name,
        success: false,
        durationMs: Date.now() - start,
        inputHash: hashInput(rawArgs),
        inputJson: { rawLength: rawArgs.length, preview: rawArgs.slice(0, 200) },
        resultJson: { error: "TOOL_ARGS_PARSE", category: argsParse.category, message: argsParse.message },
        errorCode: "TOOL_ARGS_PARSE",
        invokedBy: role,
        phase,
      },
    };
  }
  const parsedInput = normalizeAgentToolInput(name, argsParse.value);

  const executed = await runRegisteredTool(name, parsedInput, ctx, { invokedBy: role, phase });
  return {
    toolResult: executed.toolResult,
    audit: {
      ...executed.audit,
      inputHash: hashInput(rawArgs),
      durationMs: executed.audit.durationMs || Date.now() - start,
      invokedBy: role,
      phase,
    },
  };
}

function hashInput(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return { raw };
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : { value };
}