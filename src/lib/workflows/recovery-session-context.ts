import type { DatabaseClient } from "@/lib/db/client";
import type { DisruptionRow } from "@/types/database";
import type { RecoveryWorkflowState } from "@/lib/workflows/recovery-state";
import { loadMarcusRiveraPreset } from "@/lib/workflows/disruptions";

export type ActiveDisruptionSummary = {
  id: string;
  technicianId: string;
  reason: string;
  status: string;
  unavailableFrom: string;
  unavailableUntil: string | null;
  createdAt: string;
};

export type RecoveryDisruptionContext = {
  disruption: ActiveDisruptionSummary;
  latestWorkflow: {
    runId: string;
    status: string;
    state: RecoveryWorkflowState;
    startedAt: string;
  } | null;
};

export async function listActiveDisruptionsForSession(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<ActiveDisruptionSummary[]> {
  const { data, error } = await client
    .from("disruptions")
    .select("id, technician_id, reason, status, unavailable_from, unavailable_until, created_at")
    .eq("demo_session_id", demoSessionId)
    .eq("status", "active")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    technicianId: row.technician_id as string,
    reason: row.reason as string,
    status: row.status as string,
    unavailableFrom: row.unavailable_from as string,
    unavailableUntil: (row.unavailable_until as string | null) ?? null,
    createdAt: row.created_at as string,
  }));
}

export async function getActiveDisruptionForSession(
  client: DatabaseClient,
  demoSessionId: string,
  disruptionId: string,
): Promise<ActiveDisruptionSummary | null> {
  const { data, error } = await client
    .from("disruptions")
    .select("id, technician_id, reason, status, unavailable_from, unavailable_until, created_at")
    .eq("demo_session_id", demoSessionId)
    .eq("id", disruptionId)
    .eq("status", "active")
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    id: data.id as string,
    technicianId: data.technician_id as string,
    reason: data.reason as string,
    status: data.status as string,
    unavailableFrom: data.unavailable_from as string,
    unavailableUntil: (data.unavailable_until as string | null) ?? null,
    createdAt: data.created_at as string,
  };
}

export async function getLatestRecoveryWorkflowForDisruption(
  client: DatabaseClient,
  demoSessionId: string,
  disruptionId: string,
): Promise<{ runId: string; status: string; state: RecoveryWorkflowState; startedAt: string } | null> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id, status, state_json, started_at")
    .eq("demo_session_id", demoSessionId)
    .eq("workflow_type", "recovery")
    .contains("state_json", { disruptionId })
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    runId: data.id as string,
    status: data.status as string,
    state: data.state_json as RecoveryWorkflowState,
    startedAt: data.started_at as string,
  };
}

export async function getRecoveryDisruptionContext(
  client: DatabaseClient,
  demoSessionId: string,
  disruptionId: string,
): Promise<RecoveryDisruptionContext | null> {
  const disruption = await getActiveDisruptionForSession(client, demoSessionId, disruptionId);
  if (!disruption) return null;
  const latestWorkflow = await getLatestRecoveryWorkflowForDisruption(client, demoSessionId, disruptionId);
  return { disruption, latestWorkflow };
}

export async function findActiveMarcusDisruption(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<DisruptionRow | null> {
  const marcus = await loadMarcusRiveraPreset(client, demoSessionId);
  const { data, error } = await client
    .from("disruptions")
    .select("*")
    .eq("demo_session_id", demoSessionId)
    .eq("technician_id", marcus.technicianId)
    .eq("status", "active")
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (data as DisruptionRow | null) ?? null;
}
