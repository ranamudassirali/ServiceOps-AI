-- ServiceOps AI — service_role table privileges
-- Apply after 20251127000001_initial_schema.sql
--
-- Supabase SQL Editor runs migrations as a role that does not always inherit
-- privileges to service_role. Without these grants PostgREST returns
-- "permission denied for table …" even when using the service role key.

GRANT USAGE ON SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE demo_sessions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE businesses TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE customers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE technicians TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE technician_skills TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE technician_shifts TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE services TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE business_policies TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE service_requests TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE appointments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE estimates TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE disruptions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE recovery_plans TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE approvals TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE workflow_runs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE agent_steps TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tool_executions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE notifications TO service_role;

-- Intentionally no GRANTs to anon or authenticated; RLS remains enabled with no public policies.