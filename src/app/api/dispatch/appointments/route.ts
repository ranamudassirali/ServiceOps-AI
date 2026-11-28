import { NextResponse } from "next/server";
import { requireServiceSupabase } from "@/lib/db/client";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";

const CHICAGO_TZ = "America/Chicago";

export async function GET(request: Request) {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION" }, { status: 401 });
  }

  const url = new URL(request.url);
  const technicianId = url.searchParams.get("technicianId") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  const fromDate = url.searchParams.get("fromDate") ?? undefined;
  const toDate = url.searchParams.get("toDate") ?? undefined;

  const client = requireServiceSupabase();
  let query = client
    .from("appointments")
    .select(
      `
      id,
      status,
      scheduled_start,
      scheduled_end,
      quoted_price_cents,
      customer_id,
      technician_id,
      service_id,
      customers ( full_name, external_ref ),
      technicians ( full_name, employee_code ),
      services ( code, name )
    `,
    )
    .eq("demo_session_id", scope.demoSessionId)
    .order("scheduled_start", { ascending: true });

  if (technicianId) query = query.eq("technician_id", technicianId);
  if (status) query = query.eq("status", status);
  if (fromDate) query = query.gte("scheduled_start", fromDate);
  if (toDate) query = query.lte("scheduled_start", toDate);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "DB_ERROR", message: error.message }, { status: 500 });
  }

  const appointments = (data ?? []).map((row) => {
    const start = new Date(row.scheduled_start as string);
    const customersRaw = row.customers as unknown;
    const techniciansRaw = row.technicians as unknown;
    const servicesRaw = row.services as unknown;
    const customers = (Array.isArray(customersRaw) ? customersRaw[0] : customersRaw) as
      | { full_name: string; external_ref: string | null }
      | null
      | undefined;
    const technicians = (Array.isArray(techniciansRaw) ? techniciansRaw[0] : techniciansRaw) as
      | { full_name: string; employee_code: string }
      | null
      | undefined;
    const services = (Array.isArray(servicesRaw) ? servicesRaw[0] : servicesRaw) as
      | { code: string; name: string }
      | null
      | undefined;
    return {
      id: row.id,
      status: row.status,
      scheduledStart: row.scheduled_start,
      scheduledEnd: row.scheduled_end,
      scheduledStartChicago: start.toLocaleString("en-US", { timeZone: CHICAGO_TZ }),
      quotedPriceCents: row.quoted_price_cents,
      customerName: customers?.full_name ?? "Unknown",
      customerRef: customers?.external_ref ?? null,
      technicianName: technicians?.full_name ?? "Unknown",
      technicianCode: technicians?.employee_code ?? null,
      serviceCode: services?.code ?? "",
      serviceName: services?.name ?? "",
    };
  });

  return NextResponse.json({ appointments, timezone: CHICAGO_TZ });
}