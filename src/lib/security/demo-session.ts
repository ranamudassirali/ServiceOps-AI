import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { getServiceSupabase } from "@/lib/db/client";
import { getSessionByToken } from "@/lib/db/scope";
import type { SessionScope } from "@/lib/db/scope";
import { resetSessionSeedData } from "@/lib/db/reset-session-data";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";

export const DEMO_SESSION_COOKIE = "serviceops_demo_session";

export function generateSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export async function getOrCreateDemoSession(): Promise<SessionScope & { initialized: boolean }> {
  const client = getServiceSupabase();
  if (!client) {
    throw new Error("Supabase is not configured");
  }

  const cookieStore = await cookies();
  const existingToken = cookieStore.get(DEMO_SESSION_COOKIE)?.value;

  if (existingToken) {
    const row = await getSessionByToken(client, existingToken);
    if (row) {
      return {
        demoSessionId: row.id,
        sessionToken: row.session_token,
        initialized: row.initialized_at != null,
      };
    }
  }

  const sessionToken = generateSessionToken();
  const { data: session, error } = await client
    .from("demo_sessions")
    .insert({ session_token: sessionToken, label: "judge-demo" })
    .select("*")
    .single();

  if (error || !session) {
    throw new Error(`Failed to create demo session: ${error?.message ?? "unknown"}`);
  }

  try {
    await seedTexasComfortHvac(client, session.id);
    await client
      .from("demo_sessions")
      .update({ initialized_at: new Date().toISOString() })
      .eq("id", session.id);
  } catch (seedError) {
    await client.from("demo_sessions").delete().eq("id", session.id);
    throw seedError;
  }

  cookieStore.set(DEMO_SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });

  return {
    demoSessionId: session.id,
    sessionToken,
    initialized: true,
  };
}

/**
 * Resolve session from HTTP-only cookie only — never trust client-supplied session IDs in request bodies.
 */
export async function resolveDemoSessionFromCookie(): Promise<SessionScope | null> {
  const client = getServiceSupabase();
  if (!client) {
    return null;
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(DEMO_SESSION_COOKIE)?.value;
  if (!token) {
    return null;
  }

  const row = await getSessionByToken(client, token);
  if (!row) {
    return null;
  }

  return { demoSessionId: row.id, sessionToken: row.session_token };
}

export async function resetDemoSession(): Promise<SessionScope> {
  const client = getServiceSupabase();
  if (!client) {
    throw new Error("Supabase is not configured");
  }

  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    throw new Error("No active demo session cookie");
  }

  await resetSessionSeedData(client, scope.demoSessionId);
  return scope;
}