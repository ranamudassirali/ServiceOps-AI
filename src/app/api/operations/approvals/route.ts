import { NextResponse } from "next/server";

import { requireServiceSupabase } from "@/lib/db/client";
import { formatChicagoDateTime } from "@/lib/format/datetime";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";

export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }

  const client = requireServiceSupabase();
  const { data, error } = await client
    .from("approvals")
    .select("id, subject_type, subject_id, status, requested_by, created_at, decided_at, decision_notes")
    .eq("demo_session_id", scope.demoSessionId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: "DB_ERROR", message: error.message }, { status: 500 });
  }

  const approvals = (data ?? []).map((row) => ({
    ...row,
    createdChicago: formatChicagoDateTime(row.created_at),
    decidedChicago: row.decided_at ? formatChicagoDateTime(row.decided_at) : null,
  }));

  return NextResponse.json({ approvals });
}