import { NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/db/client";
import { resetDemoSession } from "@/lib/security/demo-session";

export async function POST() {
  if (!getServiceSupabase()) {
    return NextResponse.json(
      { error: "SUPABASE_NOT_CONFIGURED", message: "Supabase is not configured." },
      { status: 503 },
    );
  }

  try {
    const scope = await resetDemoSession();
    return NextResponse.json({ demoSessionId: scope.demoSessionId, reset: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reset failed";
    return NextResponse.json({ error: "SESSION_RESET_FAILED", message }, { status: 500 });
  }
}