export type ReadingMetric = 'temperature' | 'compressor_status';

export type CompressorStatus = 'running' | 'unstable' | 'stopped';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export interface SimulatedReading {
  equipmentId: string;
  /** ISO 8601 timestamp of the simulated reading */
  timestamp: string;
  metric: ReadingMetric;
  /** Celsius, required when metric is 'temperature' */
  temperatureC?: number;
  /** Required when metric is 'compressor_status' */
  compressorStatus?: CompressorStatus;
  /**
   * Optional equipment-specific upper temperature limit in Celsius.
   * When omitted, the equipment-level limit supplied to the analysis (if any)
   * applies, and otherwise the cold-storage default of -18°C.
   */
  temperatureLimitC?: number;
}

export type WarningType =
  | 'temperature_above_threshold'
  | 'temperature_rising_trend'
  | 'compressor_abnormal';

export interface DetectedWarning {
  type: WarningType;
  severity: Severity;
  /** Equipment the warning belongs to; never combined across equipment. */
  equipmentId: string;
  description: string;
  evidence: string[];
  /** Timestamp of the most recent observation backing this warning. */
  observedAt: string;
}

export interface Incident {
  id: string;
  equipmentId: string;
  detectedAt: string;
  severity: Severity;
  summary: string;
  warnings: DetectedWarning[];
}

export interface MaintenanceIntervention {
  action: string;
  outcome: 'resolved' | 'partially_resolved' | 'failed';
  notes?: string;
}

export interface HistoricalExperience {
  id: string;
  incidentSummary: string;
  warningTypes: WarningType[];
  intervention: MaintenanceIntervention;
  /** 0 = unrelated, 1 = near-identical situation */
  similarity: number;
  recordedAt: string;
}

export type RecommendationBasis = 'memory_based' | 'general_investigative';

export interface EvidenceChain {
  currentObservations: string[];
  historicalParallels: string[];
  pastInterventionOutcomes: string[];
}

export interface Recommendation {
  id: string;
  action: string;
  basis: RecommendationBasis;
  reasoning: string;
  /** 0 to 1 */
  confidence: number;
  uncertaintyNotes: string[];
  evidenceChain: EvidenceChain;
  /** Always 'pending' when produced by the agent; only a human can change it. */
  status: 'pending';
}

export interface IncidentAnalysis {
  incident: Incident;
  historicalContext: HistoricalExperience[];
  recommendations: Recommendation[];
}

export interface AnalysisResult {
  /** One entry per equipment unit; warnings are never merged across equipment. */
  incidents: IncidentAnalysis[];
  warnings: DetectedWarning[];
  dataQualityIssues: string[];
  approvalStatus: 'pending_human_approval';
}
