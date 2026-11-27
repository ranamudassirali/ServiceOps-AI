-- Phase 3 — additional workflow statuses + provider rate-limit events

ALTER TABLE workflow_runs DROP CONSTRAINT IF EXISTS workflow_runs_status_check;
ALTER TABLE workflow_runs ADD CONSTRAINT workflow_runs_status_check
  CHECK (status IN (
    'running',
    'completed',
    'failed',
    'cancelled',
    'awaiting_approval',
    'awaiting_clarification',
    'awaiting_confirmation',
    'escalated'
  ));

CREATE TABLE IF NOT EXISTS provider_rate_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_session_id UUID REFERENCES demo_sessions (id) ON DELETE CASCADE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX IF NOT EXISTS idx_provider_rate_events_recorded
  ON provider_rate_events (recorded_at DESC);

ALTER TABLE provider_rate_events ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON TABLE provider_rate_events TO service_role;