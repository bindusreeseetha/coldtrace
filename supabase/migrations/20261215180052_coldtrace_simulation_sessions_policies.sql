/*
# Replace single FOR ALL policy on simulation_sessions with per-verb policies

1. Security changes
- Drops the combined "simulation_sessions_shared_access" FOR ALL policy.
- Adds 4 separate policies (SELECT, INSERT, UPDATE, DELETE) TO anon, authenticated.
- Single-tenant demo app: data intentionally shared; policies allow access because the tables are not user-scoped. Direct API access remains locked for all other tables (service_role edge function only).
*/

DROP POLICY IF EXISTS "simulation_sessions_shared_access" ON simulation_sessions;

DROP POLICY IF EXISTS "simulation_sessions_select" ON simulation_sessions;
CREATE POLICY "simulation_sessions_select" ON simulation_sessions
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "simulation_sessions_insert" ON simulation_sessions;
CREATE POLICY "simulation_sessions_insert" ON simulation_sessions
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "simulation_sessions_update" ON simulation_sessions;
CREATE POLICY "simulation_sessions_update" ON simulation_sessions
FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "simulation_sessions_delete" ON simulation_sessions;
CREATE POLICY "simulation_sessions_delete" ON simulation_sessions
FOR DELETE TO anon, authenticated USING (true);