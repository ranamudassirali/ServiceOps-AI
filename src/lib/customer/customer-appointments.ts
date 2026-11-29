import type { DatabaseClient } from "@/lib/db/client";
import { loadCustomerAppointmentAttentionMap } from "@/lib/customer/appointment-attention";
import { formatUsdFromCents } from "@/lib/format/money";
import type { AddressJson, AppointmentRow } from "@/types/database";

export const CUSTOMER_APPOINTMENT_TIMEZONE = "America/Chicago" as const;

export type CustomerAppointmentFilter = "upcoming" | "past" | "all";

export type CustomerAppointmentCounts = {
  upcoming: number;
  completed: number;
  cancelled: number;
};

export type CustomerAppointmentListItem = {
  id: string;
  status: AppointmentRow["status"];
  serviceCode: string;
  serviceName: string;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  technicianName: string;
  address: AddressJson;
  addressLabel: string;
  quotedPriceCents: number;
  requiresEstimate: boolean;
  priceLabel: string;
  reference: string;
  isUpcoming: boolean;
  isCompleted: boolean;
  isCancelled: boolean;
  isPastScheduled: boolean;
  statusLabel: string;
  needsAttention?: boolean;
  attentionMessage?: string;
};

export type CustomerAppointmentDetail = CustomerAppointmentListItem & {
  createdAt: string;
  updatedAt: string;
  statusSummary: string;
};

type AppointmentJoinRow = {
  id: string;
  status: AppointmentRow["status"];
  scheduled_start: string;
  scheduled_end: string;
  quoted_price_cents: number;
  address_json: AddressJson;
  customer_id: string;
  demo_session_id: string;
  created_at: string;
  updated_at: string;
  technicians: { full_name: string } | { full_name: string }[] | null;
  services:
    | {
        code: string;
        name: string;
        requires_estimate: boolean;
      }
    | {
        code: string;
        name: string;
        requires_estimate: boolean;
      }[]
    | null;
};

function relOne<T>(raw: T | T[] | null | undefined): T | null {
  if (raw == null) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

export function formatAddressLabel(address: AddressJson): string {
  const line2 = address.line2 ? `, ${address.line2}` : "";
  return `${address.line1}${line2}, ${address.city}, ${address.state} ${address.postalCode}`;
}

export function durationMinutesFromRange(startIso: string, endIso: string): number {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.round(ms / 60_000);
}

export function formatCustomerServicePrice(
  quotedPriceCents: number,
  requiresEstimate: boolean,
): string {
  if (requiresEstimate) return "Estimate required";
  return formatUsdFromCents(quotedPriceCents);
}

export function isAppointmentUpcoming(
  status: AppointmentRow["status"],
  scheduledStartIso: string,
  nowMs: number = Date.now(),
): boolean {
  if (status === "cancelled" || status === "completed") return false;
  return new Date(scheduledStartIso).getTime() >= nowMs;
}

export function isAppointmentPastForFilter(
  status: AppointmentRow["status"],
  scheduledStartIso: string,
  nowMs: number = Date.now(),
): boolean {
  if (status === "completed" || status === "cancelled") return true;
  return new Date(scheduledStartIso).getTime() < nowMs;
}

export function isPastScheduledNotCompleted(
  status: AppointmentRow["status"],
  scheduledStartIso: string,
  nowMs: number = Date.now(),
): boolean {
  if (status === "completed" || status === "cancelled") return false;
  return new Date(scheduledStartIso).getTime() < nowMs;
}

export function computeCustomerAppointmentCounts(
  rows: Pick<CustomerAppointmentListItem, "status" | "scheduledStart" | "isUpcoming" | "isCompleted" | "isCancelled">[],
): CustomerAppointmentCounts {
  let upcoming = 0;
  let completed = 0;
  let cancelled = 0;
  for (const row of rows) {
    if (row.isCancelled) cancelled += 1;
    else if (row.isCompleted) completed += 1;
    else if (row.isUpcoming) upcoming += 1;
  }
  return { upcoming, completed, cancelled };
}

export function filterCustomerAppointments<T extends CustomerAppointmentListItem>(
  items: T[],
  filter: CustomerAppointmentFilter,
  nowMs: number = Date.now(),
): T[] {
  if (filter === "all") return items;
  if (filter === "upcoming") {
    return items.filter((row) => isAppointmentUpcoming(row.status, row.scheduledStart, nowMs));
  }
  return items.filter((row) => isAppointmentPastForFilter(row.status, row.scheduledStart, nowMs));
}

export function sortCustomerAppointments<T extends CustomerAppointmentListItem>(
  items: T[],
  filter: CustomerAppointmentFilter,
  nowMs: number = Date.now(),
): T[] {
  const copy = [...items];
  if (filter === "upcoming") {
    return copy.sort(
      (a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime(),
    );
  }
  if (filter === "past") {
    return copy.sort(
      (a, b) => new Date(b.scheduledStart).getTime() - new Date(a.scheduledStart).getTime(),
    );
  }
  const upcoming = copy
    .filter((row) => isAppointmentUpcoming(row.status, row.scheduledStart, nowMs))
    .sort((a, b) => new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime());
  const past = copy
    .filter((row) => isAppointmentPastForFilter(row.status, row.scheduledStart, nowMs))
    .sort((a, b) => new Date(b.scheduledStart).getTime() - new Date(a.scheduledStart).getTime());
  return [...upcoming, ...past];
}

export function formatCustomerAppointmentStatusLabel(status: AppointmentRow["status"]): string {
  return status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function customerStatusSummary(status: AppointmentRow["status"]): string {
  switch (status) {
    case "scheduled":
      return "Your visit is scheduled. Times may change if operations reschedules for coverage.";
    case "confirmed":
      return "Your appointment is confirmed for the scheduled window.";
    case "in_progress":
      return "Your service visit is in progress.";
    case "completed":
      return "This visit is marked completed in our records.";
    case "cancelled":
      return "This appointment was cancelled.";
    case "rescheduled":
      return "This appointment was rescheduled — see the updated date and time below.";
    default:
      return "Current appointment status on file.";
  }
}

function mapJoinRowToListItem(row: AppointmentJoinRow, nowMs: number): CustomerAppointmentListItem {
  const technician = relOne(row.technicians);
  const service = relOne(row.services);
  const requiresEstimate = service?.requires_estimate ?? false;
  const address = row.address_json;
  const status = row.status;

  return {
    id: row.id,
    status,
    serviceCode: service?.code ?? "",
    serviceName: service?.name ?? "Service visit",
    scheduledStart: row.scheduled_start,
    scheduledEnd: row.scheduled_end,
    durationMinutes: durationMinutesFromRange(row.scheduled_start, row.scheduled_end),
    technicianName: technician?.full_name ?? "Assigned technician",
    address,
    addressLabel: formatAddressLabel(address),
    quotedPriceCents: row.quoted_price_cents,
    requiresEstimate,
    priceLabel: formatCustomerServicePrice(row.quoted_price_cents, requiresEstimate),
    reference: row.id,
    isUpcoming: isAppointmentUpcoming(status, row.scheduled_start, nowMs),
    isCompleted: status === "completed",
    isCancelled: status === "cancelled",
    isPastScheduled: isPastScheduledNotCompleted(status, row.scheduled_start, nowMs),
    statusLabel: formatCustomerAppointmentStatusLabel(status),
  };
}

const APPOINTMENT_SELECT = `
  id,
  status,
  scheduled_start,
  scheduled_end,
  quoted_price_cents,
  address_json,
  customer_id,
  technician_id,
  demo_session_id,
  created_at,
  updated_at,
  technicians ( full_name ),
  services ( code, name, requires_estimate )
`;

export async function listCustomerAppointmentsForSession(
  client: DatabaseClient,
  demoSessionId: string,
  customerId: string,
  filter: CustomerAppointmentFilter,
  nowMs: number = Date.now(),
): Promise<{
  appointments: CustomerAppointmentListItem[];
  counts: CustomerAppointmentCounts;
  timezone: typeof CUSTOMER_APPOINTMENT_TIMEZONE;
}> {
  const { data, error } = await client
    .from("appointments")
    .select(APPOINTMENT_SELECT)
    .eq("demo_session_id", demoSessionId)
    .eq("customer_id", customerId)
    .order("scheduled_start", { ascending: true });

  if (error) {
    throw new Error(`Failed to load appointments: ${error.message}`);
  }

  const all = (data ?? []).map((row) => mapJoinRowToListItem(row as AppointmentJoinRow, nowMs));
  const attention = await loadCustomerAppointmentAttentionMap(
    client,
    demoSessionId,
    (data ?? []).map((row) => ({
      id: row.id as string,
      technician_id: row.technician_id as string,
      scheduled_start: row.scheduled_start as string,
      scheduled_end: row.scheduled_end as string,
      status: row.status as string,
    })),
  );
  for (const item of all) {
    const note = attention.get(item.id);
    if (note?.needsAttention) {
      item.needsAttention = true;
      item.attentionMessage = note.customerMessage;
    }
  }
  const counts = computeCustomerAppointmentCounts(all);
  const filtered = filterCustomerAppointments(all, filter, nowMs);
  const appointments = sortCustomerAppointments(filtered, filter, nowMs);

  return { appointments, counts, timezone: CUSTOMER_APPOINTMENT_TIMEZONE };
}

export async function getCustomerAppointmentForSession(
  client: DatabaseClient,
  demoSessionId: string,
  customerId: string,
  appointmentId: string,
  nowMs: number = Date.now(),
): Promise<CustomerAppointmentDetail | null> {
  const { data, error } = await client
    .from("appointments")
    .select(APPOINTMENT_SELECT)
    .eq("demo_session_id", demoSessionId)
    .eq("customer_id", customerId)
    .eq("id", appointmentId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load appointment: ${error.message}`);
  }
  if (!data) return null;

  const base = mapJoinRowToListItem(data as AppointmentJoinRow, nowMs);
  const attention = await loadCustomerAppointmentAttentionMap(client, demoSessionId, [
    {
      id: data.id as string,
      technician_id: data.technician_id as string,
      scheduled_start: data.scheduled_start as string,
      scheduled_end: data.scheduled_end as string,
      status: data.status as string,
    },
  ]);
  const note = attention.get(base.id);
  return {
    ...base,
    createdAt: data.created_at as string,
    updatedAt: data.updated_at as string,
    statusSummary: customerStatusSummary(base.status),
    needsAttention: note?.needsAttention,
    attentionMessage: note?.customerMessage,
  };
}

/** Fields that must never be exposed on customer appointment APIs */
export const INTERNAL_APPOINTMENT_FIELDS = [
  "demo_session_id",
  "customer_id",
  "technician_id",
  "service_id",
  "service_request_id",
  "idempotency_key",
] as const;