/** Row shapes aligned with supabase/migrations — server use only. */

export type DemoSessionRow = {
  id: string;
  session_token: string;
  label: string | null;
  initialized_at: string | null;
  reset_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BusinessRow = {
  id: string;
  demo_session_id: string;
  name: string;
  timezone: string;
  service_area_json: ServiceAreaConfig;
  created_at: string;
  updated_at: string;
};

export type ServiceAreaConfig = {
  center: { lat: number; lng: number };
  radiusMiles: number;
  coveredZipPrefixes: string[];
};

export type CustomerRow = {
  id: string;
  demo_session_id: string;
  external_ref: string | null;
  full_name: string;
  email: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string;
};

export type TechnicianRow = {
  id: string;
  demo_session_id: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  status: "active" | "inactive" | "unavailable";
  max_daily_jobs: number;
  home_zone: string | null;
  created_at: string;
  updated_at: string;
};

export type TechnicianSkillRow = {
  id: string;
  demo_session_id: string;
  technician_id: string;
  skill_code: string;
  certification_level: "standard" | "advanced" | "master";
  created_at: string;
};

export type TechnicianShiftRow = {
  id: string;
  demo_session_id: string;
  technician_id: string;
  day_of_week: number;
  shift_start_local: string;
  shift_end_local: string;
  effective_from: string | null;
  effective_to: string | null;
  created_at: string;
};

export type ServiceRow = {
  id: string;
  demo_session_id: string;
  code: string;
  name: string;
  description: string | null;
  base_price_cents: number;
  duration_minutes: number;
  required_skills: string[];
  priority_tier: "standard" | "priority" | "emergency";
  requires_estimate: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type BusinessPolicyRow = {
  id: string;
  demo_session_id: string;
  policy_key: string;
  title: string;
  policy_json: Record<string, unknown>;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type AppointmentRow = {
  id: string;
  demo_session_id: string;
  service_request_id: string | null;
  customer_id: string;
  technician_id: string;
  service_id: string;
  status: "scheduled" | "confirmed" | "in_progress" | "completed" | "cancelled" | "rescheduled";
  scheduled_start: string;
  scheduled_end: string;
  quoted_price_cents: number;
  address_json: AddressJson;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
};

export type AddressJson = {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  latitude?: number;
  longitude?: number;
};

export type DisruptionRow = {
  id: string;
  demo_session_id: string;
  technician_id: string;
  reason: string;
  unavailable_from: string;
  unavailable_until: string | null;
  status: "active" | "resolved" | "cancelled";
  metadata_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type RecoveryPlanRow = {
  id: string;
  demo_session_id: string;
  disruption_id: string;
  workflow_run_id?: string | null;
  strategy_id?: string | null;
  plan_version?: number;
  status: "proposed" | "approved" | "rejected" | "applied" | "partial";
  plan_json: Record<string, unknown>;
  impact_json: Record<string, unknown>;
  validation_json?: Record<string, unknown>;
  supervisor_json?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type NotificationRow = {
  id: string;
  demo_session_id: string;
  customer_id: string | null;
  channel: "email" | "sms" | "in_app";
  recipient: string;
  subject: string | null;
  body: string;
  status: string;
  related_entity_type: string | null;
  related_entity_id: string | null;
  metadata_json?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};