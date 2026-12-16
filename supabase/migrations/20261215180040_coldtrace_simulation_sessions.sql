/*
# Add simulation_sessions table

1. New Tables
- simulation_sessions: tracks server-controlled simulation runs
  - id (uuid, pk), scenario (normal|warning|critical), status (running|paused|stopped),
  - step (int, increments each tick for deterministic repeatable scenarios), started_at.
2. Security
- RLS enabled, single-tenant demo app so policies TO anon, authenticated USING (true) (intentionally shared data), full grants incl. service_role.
*/

CREATE TABLE IF NOT EXISTS simulation_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario text NOT NULL DEFAULT 'normal' CHECK (scenario IN ('normal','warning','critical')),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','paused','stopped')),
  step integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE simulation_sessions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON simulation_sessions TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "simulation_sessions_shared_access" ON simulation_sessions;
CREATE POLICY "simulation_sessions_shared_access" ON simulation_sessions
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);