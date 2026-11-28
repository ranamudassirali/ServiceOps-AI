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
    .from("notifications")
    .select(
      `
      id,
      channel,
      status,
      recipient,
      subject,
      body,
      created_at,
      customers ( full_name )
    `,
    )
    .eq("demo_session_id", scope.demoSessionId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: "DB_ERROR", message: error.message }, { status: 500 });
  }

  const notifications = (data ?? []).map((row) => {
    const customers = Array.isArray(row.customers) ? row.customers[0] : row.customers;
    return {
      id: row.id,
      channel: row.channel,
      status: row.status,
      recipient: row.recipient,
      subject: row.subject,
      bodyPreview: typeof row.body === "string" ? row.body.slice(0, 160) : null,
      customerName: (customers as { full_name?: string } | null)?.full_name ?? null,
      createdChicago: formatChicagoDateTime(row.created_at as string),
      simulated: true,
    };
  });

  return NextResponse.json({ notifications, simulatedDelivery: true });
}