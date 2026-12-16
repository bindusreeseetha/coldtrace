/*
# COLDTRACE demo seed

1. Purpose
- Seed demo facility HYD-COLD-01 (Hyderabad Cold Storage Facility), equipment COMP-01..03.
- Seed two labeled demonstration historical cases:
  - Case A: COMP-01 abnormal vibration + rising temp -> condenser cleaning -> verified successful.
  - Case B: COMP-02 similar warning signs -> compressor relay intervention -> failed outcome.
- Both stored as resolved incidents with maintenance records and memory events so the app can recall/compare them.
2. Idempotency
- Uses ON CONFLICT DO NOTHING on stable unique codes so re-running does not duplicate rows.
- All ids are valid UUIDs (hex digits only, version/variant nibbles set).

Note: the facilities and equipment inserts use fixed ids; they are only referenced by other seeded rows in this same file, so a fresh replay rebuilds them consistently.
*/

INSERT INTO facilities (id, code, name, location) VALUES
  ('11111111-1111-4111-8111-111111111111', 'HYD-COLD-01', 'Hyderabad Cold Storage Facility', 'Hyderabad, India')
ON CONFLICT (code) DO NOTHING;

INSERT INTO equipment (id, facility_id, code, name, equipment_type, target_temp_min, target_temp_max, warning_threshold, critical_threshold) VALUES
  ('aaaa1111-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'COMP-01', 'Compressor Unit 1', 'compressor', 2.0, 6.0, 8.0, 12.0),
  ('aaaa1111-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'COMP-02', 'Compressor Unit 2', 'compressor', 2.0, 6.0, 8.0, 12.0),
  ('aaaa1111-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'COMP-03', 'Compressor Unit 3', 'compressor', 2.0, 6.0, 8.0, 12.0)
ON CONFLICT (code) DO NOTHING;

-- Demonstration Case A: successful prior intervention on COMP-01
INSERT INTO incidents (id, code, equipment_id, facility_id, anomaly_type, severity, description, suspected_cause, status, detected_at, resolved_at)
VALUES ('cccc1111-0000-4000-8000-000000000001', 'INC-DEMO-A', 'aaaa1111-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'abnormal_vibration', 'warning',
  '[DEMO RECORD] COMP-01 showed abnormal vibration and gradually increasing temperature. Historical demonstration case with a verified successful intervention.',
  'Dirty condenser coils reducing heat rejection', 'resolved',
  now() - interval '21 days', now() - interval '20 days')
ON CONFLICT (code) DO NOTHING;

INSERT INTO maintenance_records (id, code, equipment_id, incident_id, action_performed, technician, notes, status, outcome, verification_readings, performed_at)
VALUES ('bbbb1111-0000-4000-8000-000000000001', 'MAINT-DEMO-A', 'aaaa1111-0000-4000-8000-000000000001', 'cccc1111-0000-4000-8000-000000000001',
  'Condenser cleaning and coil inspection', 'Ravi Kumar',
  '[DEMO RECORD] Condenser coils were fouled. Cleaned coils, checked refrigerant levels, verified normal vibration after 30 minutes of operation.',
  'verified_successful', 'Equipment returned to normal temperature and vibration within normal range after condenser cleaning.',
  '{"temperature": 4.2, "vibration": 0.8, "power_kw": 7.1, "compressor_state": "running"}',
  now() - interval '20 days')
ON CONFLICT (code) DO NOTHING;

INSERT INTO memory_events (event_type, incident_id, equipment_id, payload, hindsight_status)
VALUES ('retain', 'cccc1111-0000-4000-8000-000000000001', 'aaaa1111-0000-4000-8000-000000000001',
  '{"pattern":"abnormal_vibration+rising_temperature","intervention":"condenser_cleaning","outcome":"verified_successful"}', 'demo_mode')
ON CONFLICT DO NOTHING;

-- Demonstration Case B: failed prior intervention on COMP-02
INSERT INTO incidents (id, code, equipment_id, facility_id, anomaly_type, severity, description, suspected_cause, status, detected_at, resolved_at)
VALUES ('cccc1111-0000-4000-8000-000000000002', 'INC-DEMO-B', 'aaaa1111-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'high_temperature', 'critical',
  '[DEMO RECORD] COMP-02 temperature rose past critical threshold. Historical demonstration case where the first intervention did NOT resolve the issue.',
  'Suspected refrigerant leak, initially misdiagnosed as control fault', 'resolved',
  now() - interval '14 days', now() - interval '13 days')
ON CONFLICT (code) DO NOTHING;

INSERT INTO maintenance_records (id, code, equipment_id, incident_id, action_performed, technician, notes, status, outcome, verification_readings, performed_at)
VALUES ('bbbb1111-0000-4000-8000-000000000002', 'MAINT-DEMO-B', 'aaaa1111-0000-4000-8000-000000000002', 'cccc1111-0000-4000-8000-000000000002',
  'Compressor control relay replacement', 'Sneha Reddy',
  '[DEMO RECORD] Relay replacement attempted based on control fault diagnosis. Temperature continued rising after replacement. Root cause was later found to be a refrigerant leak.',
  'failed', 'Intervention FAILED: temperature did not recover. Actual root cause was a refrigerant leak requiring different repair.',
  '{"temperature": 12.8, "vibration": 1.9, "power_kw": 9.4, "compressor_state": "unstable"}',
  now() - interval '13 days')
ON CONFLICT (code) DO NOTHING;

INSERT INTO memory_events (event_type, incident_id, equipment_id, payload, hindsight_status)
VALUES ('retain', 'cccc1111-0000-4000-8000-000000000002', 'aaaa1111-0000-4000-8000-000000000002',
  '{"pattern":"rising_temperature+unstable_compressor","intervention":"relay_replacement","outcome":"failed","actual_root_cause":"refrigerant_leak"}', 'demo_mode')
ON CONFLICT DO NOTHING;