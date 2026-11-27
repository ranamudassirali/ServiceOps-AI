import type { DatabaseClient } from "@/lib/db/client";
import type { DemoSessionRow } from "@/types/database";

export async function getSessionByToken(
  client: DatabaseClient,
  sessionToken: string,
): Promise<DemoSessionRow | null> {
  const { data, error } = await client
    .from("demo_sessions")
    .select("*")
    .eq("session_token", sessionToken)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load demo session: ${error.message}`);
  }
  return data as DemoSessionRow | null;
}

export type SessionScope = {
  demoSessionId: string;
  sessionToken: string;
};