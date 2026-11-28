import { NextResponse } from "next/server";

import { requireServiceSupabase } from "@/lib/db/client";
import { formatChicagoDateTime } from "@/lib/format/datetime";
import {
  countTechnicianRoster,
  deriveRecoveryExposure,
  shortRunId,
} from "@/lib/overview/session-metrics";
import type { RecoveryWorkflowState } from "@/lib/workflows/recovery-state";
import { resolveDemoSessionFromCookie } from "@/lib/security/demo-session";

export async function GET() {
  const scope = await resolveDemoSessionFromCookie();
  if (!scope) {
    return NextResponse.json({ error: "NO_SESSION", hasSession: false }, { status: 401 });
  }

  const client = requireServiceSupabase();
  const sessionId = scope.demoSessionId;
  const now = new Date().toISOString();

  const [
    appointmentsRes,
    techniciansRes,
    disruptionsRes,
    approvalsRes,
    completedWorkflowsRes,
    awaitingApprovalWorkflowsRes,
    upcomingRes,
    activityRes,
  ] = await Promise.all([
    client.from("appointments").select("id, status, quoted_price_cents", { count: "exact" }).eq("demo_session_id", sessionId),
    client.from("technicians").select("id, status", { count: "exact" }).eq("demo_session_id", sessionId),
    client
      .from("disruptions")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", sessionId)
      .eq("status", "active"),
    client
      .from("approvals")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", sessionId)
      .eq("status", "pending"),
    client
      .from("workflow_runs")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", sessionId)
      .eq("status", "completed"),
    client
      .from("workflow_runs")
      .select("id", { count: "exact", head: true })
      .eq("demo_session_id", sessionId)
      .eq("status", "awaiting_approval"),
    client
      .from("appointments")
      .select(
        `
        id,
        status,
        scheduled_start,
        quoted_price_cents,
        customers ( full_name ),
        services ( name ),
        technicians ( full_name )
      `,
      )
      .eq("demo_session_id", sessionId)
      .gte("scheduled_start", now)
      .in("status", ["scheduled", "confirmed"])
      .order("scheduled_start", { ascending: true })
      .limit(6),
    client
      .from("workflow_runs")
      .select("id, workflow_type, status, started_at, completed_at")
      .eq("demo_session_id", sessionId)
      .order("started_at", { ascending: false })
      .limit(8),
  ]);

  if (appointmentsRes.error) {
    return NextResponse.json({ error: "DB_ERROR", message: appointmentsRes.error.message }, { status: 500 });
  }

  const appointments = appointmentsRes.data ?? [];
  const scheduled = appointments.filter((a) => a.status === "scheduled" || a.status === "confirmed").length;
  const technicians = techniciansRes.data ?? [];
  const roster = countTechnicianRoster(technicians);

  const latestRecovery = (activityRes.data ?? []).find((w) => w.workflow_type === "recovery");
  let recoveryExposure = null as ReturnType<typeof deriveRecoveryExposure>;
  if (latestRecovery) {
    const { data: run } = await client
      .from("workflow_runs")
      .select("state_json, status")
      .eq("id", latestRecovery.id)
      .single();
    recoveryExposure = deriveRecoveryExposure(run?.state_json as RecoveryWorkflowState);
  }

  const upcoming = (upcomingRes.data ?? []).map((row) => {
    const customers = normalizeJoin<{ full_name: string }>(row.customers);
    const services = normalizeJoin<{ name: string }>(row.services);
    const techs = normalizeJoin<{ full_name: string }>(row.technicians);
    return {
      id: row.id,
      status: row.status,
      customerName: customers?.full_name ?? "Customer",
      serviceName: services?.name ?? "Service",
      technicianName: techs?.full_name ?? "Technician",
      scheduledChicago: formatChicagoDateTime(row.scheduled_start as string),
      quotedPriceCents: row.quoted_price_cents as number,
    };
  });

  return NextResponse.json({
    hasSession: true,
    workspace: "Texas Comfort HVAC",
    generatedAtChicago: formatChicagoDateTime(now),
    metrics: {
      totalAppointments: appointments.length,
      scheduledAppointments: scheduled,
      activeOnRoster: roster.activeOnRoster,
      unavailableTechnicians: roster.unavailable,
      totalTechnicians: roster.total,
      activeDisruptions: disruptionsRes.count ?? 0,
      pendingApprovals: approvalsRes.count ?? 0,
      awaitingApprovalWorkflows: awaitingApprovalWorkflowsRes.count ?? 0,
      completedWorkflows: completedWorkflowsRes.count ?? 0,
      originalDisruptionExposureCents: recoveryExposure?.originalDisruptionExposureCents ?? null,
      remainingBookingValueAtRiskCents: recoveryExposure?.remainingBookingValueAtRiskCents ?? null,
      scheduledValuePreservedCents: recoveryExposure?.scheduledValuePreservedCents ?? null,
      recoveryApplied: recoveryExposure?.applied ?? false,
      recoveryRecoveredCount: recoveryExposure?.recoveredCount ?? null,
      recoveryUnresolvedCount: recoveryExposure?.unresolvedCount ?? null,
    },
    upcomingAppointments: upcoming,
    recentWorkflows: (activityRes.data ?? []).map((w) => ({
      id: w.id,
      shortId: shortRunId(w.id as string),
      workflowType: w.workflow_type,
      status: w.status,
      startedChicago: formatChicagoDateTime(w.started_at),
    })),
  });
}

function normalizeJoin<T>(value: unknown): T | null {
  if (value == null) return null;
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return value as T;
}