import path from "node:path";
import dotenv from "dotenv";
import { resetSupabaseClientCache } from "@/lib/db/client";

/** Load .env then .env.local (Vitest runs with NODE_ENV=test; dotenv avoids @next/env test skip). */
dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), override: true, quiet: true });

resetSupabaseClientCache();