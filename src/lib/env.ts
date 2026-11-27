import { z } from "zod";

const serverEnvSchema = z.object({
  LITELLM_API_KEY: z.string().optional(),
  LITELLM_BASE_URL: z
    .string()
    .url()
    .default("https://apissidevbuddy-qa.ssidecisions.com/litellm/v1"),
  LITELLM_REASONING_MODEL: z.string().default("claude-sonnet-5-5"),
  LITELLM_FAST_MODEL: z.string().default("claude-haiku"),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  AGENT_MODE: z.enum(["demo", "development", "production"]).default("demo"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Parse server-only environment variables (no secrets logged). */
export function getServerEnv(): ServerEnv {
  return serverEnvSchema.parse({
    LITELLM_API_KEY: process.env.LITELLM_API_KEY,
    LITELLM_BASE_URL: process.env.LITELLM_BASE_URL,
    LITELLM_REASONING_MODEL: process.env.LITELLM_REASONING_MODEL,
    LITELLM_FAST_MODEL: process.env.LITELLM_FAST_MODEL,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    AGENT_MODE: process.env.AGENT_MODE,
  });
}