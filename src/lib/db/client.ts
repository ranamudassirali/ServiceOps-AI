import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";

export type DatabaseClient = SupabaseClient;

let cachedClient: DatabaseClient | null | undefined;

/**
 * Server-only Supabase client (service role). Returns null when credentials are not configured
 * so typecheck/build succeed without a live database.
 */
export function getServiceSupabase(): DatabaseClient | null {
  if (cachedClient !== undefined) {
    return cachedClient;
  }

  const env = getServerEnv();
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    cachedClient = null;
    return null;
  }

  cachedClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return cachedClient;
}

export function requireServiceSupabase(): DatabaseClient {
  const client = getServiceSupabase();
  if (!client) {
    throw new Error(
      "Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
    );
  }
  return client;
}

/** Reset cached client (tests only). */
export function resetSupabaseClientCache(): void {
  cachedClient = undefined;
}