-- ServiceOps AI — Phase 2 initial schema (synthetic demo data only)
-- Run in Supabase SQL Editor or via CLI after explicit approval.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- ─── Demo sessions ───────────────────────────────────────────────────────────

CREATE TABLE demo_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token TEXT NOT NULL UNIQUE,
  label TEXT,
  initialized_at TIMESTAMPTZ,
  reset_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_demo_sessions_token ON demo_sessions (session_token);

-- ─── Businesses ──────────────────────────────────────────────────────────────

CREATE TABLE businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Chicago',
  service_area_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (demo_session_id)
);

CREATE INDEX idx_businesses_session ON businesses (demo_session_id);

-- ─── Customers ───────────────────────────────────────────────────────────────

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  external_ref TEXT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  address_line1 TEXT NOT NULL,
  address_line2 TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'TX',
  postal_code TEXT NOT NULL,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_customers_session ON customers (demo_session_id);
CREATE INDEX idx_customers_email ON customers (demo_session_id, email);

-- ─── Technicians ───────────────────────────────────────────────────────────────

CREATE TABLE technicians (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'unavailable')),
  max_daily_jobs INTEGER NOT NULL DEFAULT 6,
  home_zone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (demo_session_id, employee_code)
);

CREATE INDEX idx_technicians_session ON technicians (demo_session_id);
CREATE INDEX idx_technicians_status ON technicians (demo_session_id, status);

-- ─── Technician skills ─────────────────────────────────────────────────────────

CREATE TABLE technician_skills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  technician_id UUID NOT NULL REFERENCES technicians (id) ON DELETE CASCADE,
  skill_code TEXT NOT NULL,
  certification_level TEXT NOT NULL DEFAULT 'standard'
    CHECK (certification_level IN ('standard', 'advanced', 'master')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (technician_id, skill_code)
);

CREATE INDEX idx_technician_skills_session ON technician_skills (demo_session_id);
CREATE INDEX idx_technician_skills_tech ON technician_skills (technician_id);

-- ─── Technician shifts ─────────────────────────────────────────────────────────

CREATE TABLE technician_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  technician_id UUID NOT NULL REFERENCES technicians (id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  shift_start_local TIME NOT NULL,
  shift_end_local TIME NOT NULL,
  effective_from DATE,
  effective_to DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  CHECK (shift_end_local > shift_start_local)
);

CREATE INDEX idx_technician_shifts_session ON technician_shifts (demo_session_id);
CREATE INDEX idx_technician_shifts_tech ON technician_shifts (technician_id, day_of_week);

-- ─── Services ──────────────────────────────────────────────────────────────────

CREATE TABLE services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  base_price_cents INTEGER NOT NULL CHECK (base_price_cents >= 0),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  required_skills TEXT[] NOT NULL DEFAULT '{}',
  priority_tier TEXT NOT NULL DEFAULT 'standard'
    CHECK (priority_tier IN ('standard', 'priority', 'emergency')),
  requires_estimate BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (demo_session_id, code)
);

CREATE INDEX idx_services_session ON services (demo_session_id);

-- ─── Business policies ─────────────────────────────────────────────────────────

CREATE TABLE business_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  policy_key TEXT NOT NULL,
  title TEXT NOT NULL,
  policy_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (demo_session_id, policy_key)
);

CREATE INDEX idx_business_policies_session ON business_policies (demo_session_id);

-- ─── Service requests ──────────────────────────────────────────────────────────

CREATE TABLE service_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES services (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'quoted', 'confirmed', 'booked', 'cancelled', 'escalated')),
  urgency TEXT NOT NULL DEFAULT 'normal'
    CHECK (urgency IN ('low', 'normal', 'high', 'emergency')),
  description TEXT,
  service_address_json JSONB NOT NULL,
  customer_confirmed_at TIMESTAMPTZ,
  safety_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_service_requests_session ON service_requests (demo_session_id);

-- ─── Appointments ────────────────────────────────────────────────────────────────

CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  service_request_id UUID REFERENCES service_requests (id) ON DELETE SET NULL,
  customer_id UUID NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  technician_id UUID NOT NULL REFERENCES technicians (id) ON DELETE RESTRICT,
  service_id UUID NOT NULL REFERENCES services (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'rescheduled')),
  scheduled_start TIMESTAMPTZ NOT NULL,
  scheduled_end TIMESTAMPTZ NOT NULL,
  quoted_price_cents INTEGER NOT NULL CHECK (quoted_price_cents >= 0),
  address_json JSONB NOT NULL,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  CHECK (scheduled_end > scheduled_start),
  UNIQUE (demo_session_id, idempotency_key)
);

CREATE INDEX idx_appointments_session ON appointments (demo_session_id);
CREATE INDEX idx_appointments_technician_time ON appointments (technician_id, scheduled_start, scheduled_end);
CREATE INDEX idx_appointments_status ON appointments (demo_session_id, status);

ALTER TABLE appointments
  ADD CONSTRAINT appointments_no_overlap_active
  EXCLUDE USING gist (
    demo_session_id WITH =,
    technician_id WITH =,
    tstzrange(scheduled_start, scheduled_end, '[)') WITH &&
  )
  WHERE (status IN ('scheduled', 'confirmed', 'in_progress'));

-- ─── Estimates ───────────────────────────────────────────────────────────────────

CREATE TABLE estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  service_request_id UUID NOT NULL REFERENCES service_requests (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'approved', 'rejected', 'expired')),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  line_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  valid_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_estimates_session ON estimates (demo_session_id);

-- ─── Disruptions ─────────────────────────────────────────────────────────────────

CREATE TABLE disruptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  technician_id UUID NOT NULL REFERENCES technicians (id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  unavailable_from TIMESTAMPTZ NOT NULL,
  unavailable_until TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'resolved', 'cancelled')),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_disruptions_session ON disruptions (demo_session_id);
CREATE INDEX idx_disruptions_technician ON disruptions (technician_id, unavailable_from);

-- ─── Recovery plans ──────────────────────────────────────────────────────────────

CREATE TABLE recovery_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  disruption_id UUID NOT NULL REFERENCES disruptions (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed', 'approved', 'rejected', 'applied', 'partial')),
  plan_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  impact_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_recovery_plans_session ON recovery_plans (demo_session_id);

-- ─── Approvals ─────────────────────────────────────────────────────────────────────

CREATE TABLE approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL
    CHECK (subject_type IN ('recovery_plan', 'booking', 'schedule_change', 'estimate')),
  subject_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  requested_by TEXT,
  decided_at TIMESTAMPTZ,
  decision_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_approvals_session ON approvals (demo_session_id, status);

-- ─── Workflow runs ─────────────────────────────────────────────────────────────────

CREATE TABLE workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  workflow_type TEXT NOT NULL CHECK (workflow_type IN ('booking', 'recovery', 'other')),
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'failed', 'cancelled', 'awaiting_approval')),
  state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (demo_session_id, idempotency_key)
);

CREATE INDEX idx_workflow_runs_session ON workflow_runs (demo_session_id);

-- ─── Agent steps ───────────────────────────────────────────────────────────────────

CREATE TABLE agent_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  workflow_run_id UUID NOT NULL REFERENCES workflow_runs (id) ON DELETE CASCADE,
  agent_name TEXT NOT NULL,
  step_order INTEGER NOT NULL,
  phase TEXT NOT NULL,
  summary TEXT NOT NULL,
  output_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_agent_steps_run ON agent_steps (workflow_run_id, step_order);

-- ─── Tool executions ───────────────────────────────────────────────────────────────

CREATE TABLE tool_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  workflow_run_id UUID REFERENCES workflow_runs (id) ON DELETE SET NULL,
  tool_name TEXT NOT NULL,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('read', 'write')),
  input_hash TEXT NOT NULL,
  input_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_json JSONB,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  error_code TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  UNIQUE (demo_session_id, tool_name, idempotency_key)
);

CREATE INDEX idx_tool_executions_session ON tool_executions (demo_session_id);

-- ─── Notifications (simulated outbox) ────────────────────────────────────────────────

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID NOT NULL REFERENCES demo_sessions (id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers (id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'in_app')),
  recipient TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'simulated_queued'
    CHECK (status IN ('simulated_queued', 'simulated_sent', 'failed', 'cancelled')),
  related_entity_type TEXT,
  related_entity_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX idx_notifications_session ON notifications (demo_session_id);

-- ─── Session consistency triggers (FK demo_session_id alignment) ───────────────────

CREATE OR REPLACE FUNCTION enforce_child_demo_session_id()
RETURNS TRIGGER AS $$
DECLARE
  parent_session UUID;
BEGIN
  IF TG_TABLE_NAME = 'technician_skills' THEN
    SELECT demo_session_id INTO parent_session FROM technicians WHERE id = NEW.technician_id;
  ELSIF TG_TABLE_NAME = 'technician_shifts' THEN
    SELECT demo_session_id INTO parent_session FROM technicians WHERE id = NEW.technician_id;
  ELSIF TG_TABLE_NAME = 'service_requests' THEN
    SELECT demo_session_id INTO parent_session FROM customers WHERE id = NEW.customer_id;
    IF parent_session IS DISTINCT FROM (SELECT demo_session_id FROM services WHERE id = NEW.service_id) THEN
      RAISE EXCEPTION 'service_request customer and service must share demo_session_id';
    END IF;
  ELSIF TG_TABLE_NAME = 'appointments' THEN
    SELECT demo_session_id INTO parent_session FROM customers WHERE id = NEW.customer_id;
    IF parent_session IS DISTINCT FROM (SELECT demo_session_id FROM technicians WHERE id = NEW.technician_id) THEN
      RAISE EXCEPTION 'appointment customer and technician must share demo_session_id';
    END IF;
    IF parent_session IS DISTINCT FROM (SELECT demo_session_id FROM services WHERE id = NEW.service_id) THEN
      RAISE EXCEPTION 'appointment customer and service must share demo_session_id';
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  IF parent_session IS NOT NULL AND NEW.demo_session_id IS DISTINCT FROM parent_session THEN
    RAISE EXCEPTION 'demo_session_id mismatch for %', TG_TABLE_NAME;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_technician_skills_session
  BEFORE INSERT OR UPDATE ON technician_skills
  FOR EACH ROW EXECUTE FUNCTION enforce_child_demo_session_id();

CREATE TRIGGER trg_technician_shifts_session
  BEFORE INSERT OR UPDATE ON technician_shifts
  FOR EACH ROW EXECUTE FUNCTION enforce_child_demo_session_id();

CREATE TRIGGER trg_service_requests_session
  BEFORE INSERT OR UPDATE ON service_requests
  FOR EACH ROW EXECUTE FUNCTION enforce_child_demo_session_id();

CREATE TRIGGER trg_appointments_session
  BEFORE INSERT OR UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION enforce_child_demo_session_id();

-- ─── Row Level Security (deny direct anon/authenticated access) ──────────────────────

ALTER TABLE demo_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE technicians ENABLE ROW LEVEL SECURITY;
ALTER TABLE technician_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE technician_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE estimates ENABLE ROW LEVEL SECURITY;
ALTER TABLE disruptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE tool_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- No policies for anon/authenticated: service role bypasses RLS from the Next.js server.