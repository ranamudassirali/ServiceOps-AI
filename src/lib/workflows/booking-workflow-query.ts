import type { DatabaseClient } from "@/lib/db/client";
import type { BookingWorkflowState } from "@/lib/workflows/booking-state";
import type { WorkflowRunRecord } from "@/lib/workflows/workflow-run-read";

export const IN_FLIGHT_BOOKING_STATUSES = [
  "running",
  "awaiting_clarification",
  "awaiting_confirmation",
] as const;

export type BookingRunRow = {
  id: string;
  status: string;
  started_at: string;
  state_json: BookingWorkflowState;
};

export async function listRecentBookingRuns(
  client: DatabaseClient,
  demoSessionId: string,
  limit = 12,
): Promise<BookingRunRow[]> {
  const { data, error } = await client
    .from("workflow_runs")
    .select("id, status, started_at, state_json")
    .eq("demo_session_id", demoSessionId)
    .eq("workflow_type", "booking")
    .order("started_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return (data ?? []) as BookingRunRow[];
}

function matchesPortalCustomer(row: BookingRunRow, portalCustomerId: string): boolean {
  const state = row.state_json;
  return state.bookingChannel === "customer_portal" && state.portalCustomerId === portalCustomerId;
}

function matchesOperations(row: BookingRunRow): boolean {
  const channel = row.state_json.bookingChannel;
  return channel === "operations" || channel === undefined;
}

export function pickRestorablePortalWorkflow(
  rows: BookingRunRow[],
  portalCustomerId: string,
): BookingRunRow | null {
  const scoped = rows.filter((r) => matchesPortalCustomer(r, portalCustomerId));
  const inFlight = scoped.find((r) =>
    (IN_FLIGHT_BOOKING_STATUSES as readonly string[]).includes(r.status),
  );
  if (inFlight) return inFlight;
  const completed = scoped.find((r) => r.status === "completed");
  return completed ?? null;
}

export function pickRestorableOperationsWorkflow(rows: BookingRunRow[]): BookingRunRow | null {
  const scoped = rows.filter(matchesOperations);
  const inFlight = scoped.find((r) =>
    (IN_FLIGHT_BOOKING_STATUSES as readonly string[]).includes(r.status),
  );
  if (inFlight) return inFlight;
  return scoped.find((r) => r.status === "completed") ?? null;
}

export function toWorkflowRunRecord(row: BookingRunRow): WorkflowRunRecord {
  return {
    id: row.id,
    status: row.status,
    workflow_type: "booking",
    state_json: row.state_json,
    started_at: row.started_at,
  };
}