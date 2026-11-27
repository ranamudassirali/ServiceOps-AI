import path from "node:path";
import dotenv from "dotenv";
import { resetSupabaseClientCache } from "@/lib/db/client";

/** Load .env then .env.local (Vitest runs with NODE_ENV=test; dotenv avoids @next/env test skip). */
dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), override: true, quiet: true });

/** Vitest must never consume live LiteLLM credits regardless of local .env.local. */
process.env.LLM_EXECUTION_MODE = "mock";
process.env.LLM_LIVE_ENABLED = "false";

resetSupabaseClientCache();