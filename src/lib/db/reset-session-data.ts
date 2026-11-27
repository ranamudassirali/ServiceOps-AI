import type { DatabaseClient } from "@/lib/db/client";
import { seedTexasComfortHvac } from "@/lib/db/seed/texas-comfort";

const SESSION_SCOPED_TABLES = [
  "tool_executions",
  "agent_steps",
  "workflow_runs",
  "notifications",
  "approvals",
  "recovery_plans",
  "disruptions",
  "estimates",
  "appointments",
  "service_requests",
  "business_policies",
  "services",
  "technician_shifts",
  "technician_skills",
  "technicians",
  "customers",
  "businesses",
] as const;

/** Delete synthetic business rows for one demo session, then re-seed Texas Comfort HVAC. */
export async function resetSessionSeedData(
  client: DatabaseClient,
  demoSessionId: string,
): Promise<void> {
  for (const table of SESSION_SCOPED_TABLES) {
    const { error } = await client.from(table).delete().eq("demo_session_id", demoSessionId);
    if (error) {
      throw new Error(`Reset failed on ${table}: ${error.message}`);
    }
  }

  await seedTexasComfortHvac(client, demoSessionId);

  await client
    .from("demo_sessions")
    .update({
      reset_at: new Date().toISOString(),
      initialized_at: new Date().toISOString(),
    })
    .eq("id", demoSessionId);
}