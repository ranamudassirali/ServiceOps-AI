import type { z } from "zod";

/** OpenAI tool parameters — strict validation runs in tool-bridge before execution. */
export function zodToJsonSchema(schema: z.ZodType): Record<string, unknown> {
  void schema;
  return { type: "object", additionalProperties: true };
}