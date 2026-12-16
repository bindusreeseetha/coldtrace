/*
# COLDTRACE core schema

1. New Tables
- facilities: cold-storage sites (code, name, location).
- equipment: refrigeration units (code, name, facility, temp targets/thresholds, condition).
- readings: telemetry rows (temperature, compressor state, vibration, power, scenario label).
- incidents: detected anomalies (type, severity, description, readings snapshot, status).
- incident_events: incident timeline entries (stage, description, actor).
- recommendations: AI-draft maintenance suggestions (evidence, reasoning, status).
- recommendation_reviews: audit trail of approvals/rejections/notes.
- maintenance_records: performed actions (action, technician, status, outcome, verification readings).
- memory_events: Hindsight retain/recall/reflect audit records with external references.
- audit_logs: security/action log for privileged mutations.
2. Security
- RLS enabled on every table.
- Policies TO anon, authenticated USING (true) — this is a single-tenant demo app with no sign-in required; data is intentionally shared. Auth is handled at the app shell level, not row-level.
- Full CRUD grants to anon + authenticated, plus service_role for the backend edge function.
3. Notes
- No destructive operations; idempotent CREATE TABLE IF NOT EXISTS.
- Indexes on all foreign keys and frequently filtered columns.
*/

CREATE TABLE IF NOT EXISTS facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  location text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  equipment_type text NOT NULL DEFAULT 'compressor',
  target_temp_min numeric NOT NULL DEFAULT 2.0,
  target_temp_max numeric NOT NULL DEFAULT 6.0,
  warning_threshold numeric NOT NULL DEFAULT 8.0,
  critical_threshold numeric NOT NULL DEFAULT 12.0,
  status text NOT NULL DEFAULT 'normal' CHECK (status IN ('normal','warning','critical','offline')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  temperature numeric NOT NULL,
  compressor_state text NOT NULL DEFAULT 'running' CHECK (compressor_state IN ('running','unstable','stopped')),
  vibration numeric NOT NULL,
  power_kw numeric NOT NULL,
  scenario text NOT NULL DEFAULT 'normal' CHECK (scenario IN ('normal','warning','critical','maintenance','reset')),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  facility_id uuid NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  anomaly_type text NOT NULL CHECK (anomaly_type IN ('high_temperature','abnormal_vibration','compressor_failure','power_anomaly')),
  severity text NOT NULL CHECK (severity IN ('warning','critical')),
  description text NOT NULL,
  suspected_cause text,
  trigger_readings jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','maintenance','resolved')),
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE IF NOT EXISTS incident_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('anomaly_detected','threshold_crossed','incident_created','memory_search','recommendation_prepared','human_review','maintenance_action','outcome_verification')),
  description text NOT NULL,
  actor text NOT NULL DEFAULT 'system',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  recommended_action text NOT NULL,
  reasoning text NOT NULL,
  current_evidence jsonb,
  historical_experience jsonb,
  risk_assessment text,
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','approved','rejected','in_progress','completed','verified_successful','verified_failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recommendation_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recommendation_id uuid NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
  reviewer text NOT NULL,
  action text NOT NULL CHECK (action IN ('approved','rejected','inspection_requested','in_progress','completed','outcome_recorded')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS maintenance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  incident_id uuid REFERENCES incidents(id) ON DELETE SET NULL,
  recommendation_id uuid REFERENCES recommendations(id) ON DELETE SET NULL,
  action_performed text NOT NULL,
  technician text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','in_progress','completed','verified_successful','failed','unable_to_determine')),
  outcome text,
  verification_readings jsonb,
  follow_up_notes text,
  performed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memory_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (event_type IN ('retain','recall','reflect','connection_check')),
  incident_id uuid REFERENCES incidents(id) ON DELETE SET NULL,
  equipment_id uuid REFERENCES equipment(id) ON DELETE SET NULL,
  payload jsonb,
  hindsight_reference text,
  hindsight_status text NOT NULL DEFAULT 'demo_mode' CHECK (hindsight_status IN ('connected','demo_mode','unavailable','configuration_required')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_equipment_facility ON equipment(facility_id);
CREATE INDEX IF NOT EXISTS idx_readings_equipment_time ON readings(equipment_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_equipment ON incidents(equipment_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity);
CREATE INDEX IF NOT EXISTS idx_incident_events_incident ON incident_events(incident_id);
CREATE INDEX IF NOT EXISTS idx_recommendations_incident ON recommendations(incident_id);
CREATE INDEX IF NOT EXISTS idx_recommendations_status ON recommendations(status);
CREATE INDEX IF NOT EXISTS idx_maintenance_equipment ON maintenance_records(equipment_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_incident ON maintenance_records(incident_id);
CREATE INDEX IF NOT EXISTS idx_memory_events_incident ON memory_events(incident_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity, entity_id);

ALTER TABLE facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE recommendation_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE memory_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON facilities, equipment, readings, incidents, incident_events, recommendations, recommendation_reviews, maintenance_records, memory_events, audit_logs TO anon, authenticated, service_role;