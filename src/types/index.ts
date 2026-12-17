export type EquipmentStatus = 'normal' | 'warning' | 'critical' | 'offline';
export type CompressorState = 'running' | 'unstable' | 'stopped';
export type Scenario = 'normal' | 'warning' | 'critical';
export type IncidentStatus = 'open' | 'in_review' | 'maintenance' | 'resolved';
export type Severity = 'warning' | 'critical';
export type AnomalyType = 'high_temperature' | 'abnormal_vibration' | 'compressor_failure' | 'power_anomaly';
export type RecommendationStatus = 'pending_review' | 'approved' | 'rejected' | 'in_progress' | 'completed' | 'verified_successful' | 'verified_failed';
export type MaintenanceStatus = 'proposed' | 'approved' | 'in_progress' | 'completed' | 'verified_successful' | 'failed' | 'unable_to_determine';
export type MemoryEventType = 'retain' | 'recall' | 'reflect' | 'connection_check';

export interface Facility {
  id: string;
  code: string;
  name: string;
  location: string | null;
}

export interface Equipment {
  id: string;
  facility_id: string;
  code: string;
  name: string;
  equipment_type: string;
  target_temp_min: number;
  target_temp_max: number;
  warning_threshold: number;
  critical_threshold: number;
  status: EquipmentStatus;
  facilities?: { code: string; name: string };
  readings?: Reading[];
}

export interface Reading {
  id: string;
  equipment_id: string;
  temperature: number;
  compressor_state: CompressorState;
  vibration: number;
  power_kw: number;
  scenario: string;
  recorded_at: string;
  equipment?: { code: string };
}

export interface IncidentEvent {
  id: string;
  incident_id: string;
  stage: string;
  description: string;
  actor: string;
  created_at: string;
}

export interface Incident {
  id: string;
  code: string;
  equipment_id: string;
  facility_id: string;
  anomaly_type: AnomalyType;
  severity: Severity;
  description: string;
  suspected_cause: string | null;
  trigger_readings: Record<string, number | string> | null;
  status: IncidentStatus;
  detected_at: string;
  resolved_at: string | null;
  equipment?: { code: string; name: string };
  facilities?: { code: string; name: string };
  events?: IncidentEvent[];
  recommendations?: Recommendation[];
  maintenance?: MaintenanceRecord[];
}

export interface Recommendation {
  id: string;
  code: string;
  incident_id: string;
  equipment_id: string;
  recommended_action: string;
  reasoning: string;
  current_evidence: Record<string, number | string> | null;
  historical_experience: { retrieved?: number; successful?: number; failed?: number; source?: string } | null;
  risk_assessment: string | null;
  status: RecommendationStatus;
  created_at: string;
  incidents?: { code: string; status: string; severity: string };
  equipment?: { code: string; name: string };
  reviews?: RecommendationReview[];
}

export interface RecommendationReview {
  id: string;
  recommendation_id: string;
  reviewer: string;
  action: string;
  note: string | null;
  created_at: string;
}

export interface MaintenanceRecord {
  id: string;
  code: string;
  equipment_id: string;
  incident_id: string | null;
  recommendation_id: string | null;
  action_performed: string;
  technician: string;
  notes: string | null;
  status: MaintenanceStatus;
  outcome: string | null;
  verification_readings: Record<string, number | string> | null;
  follow_up_notes: string | null;
  performed_at: string;
  incidents?: { code: string };
  equipment?: { code: string; name: string };
}

export interface MemoryEvent {
  id: string;
  event_type: MemoryEventType;
  incident_id: string | null;
  equipment_id: string | null;
  payload: Record<string, unknown> | null;
  hindsight_reference: string | null;
  hindsight_status: string;
  created_at: string;
  incidents?: { code: string; description: string; suspected_cause: string | null; anomaly_type: string; severity: string };
  maintenance_records?: {
    action_performed: string;
    technician: string;
    status: string;
    outcome: string | null;
    notes: string | null;
    performed_at: string;
  };
}

export interface SimulationSession {
  id: string;
  scenario: Scenario;
  status: 'running' | 'paused' | 'stopped';
  step: number;
  started_at: string;
}

export interface OverviewData {
  equipment: Equipment[];
  incidents: Incident[];
  memoryCount: number;
  latestReadings: Reading[];
  stats: {
    totalEquipment: number;
    normal: number;
    warning: number;
    critical: number;
    activeIncidents: number;
    totalIncidents: number;
    criticalIncidents: number;
  };
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  message: string;
}

export interface ApiError {
  success: false;
  error: { code: string; message: string };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
