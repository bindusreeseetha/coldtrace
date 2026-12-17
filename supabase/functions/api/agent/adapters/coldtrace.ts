import type {
  AnalysisResult,
  Recommendation,
  Severity,
  SimulatedReading,
  WarningType,
} from '../types.ts';

/**
 * Structural types matching the team repo's src/types/index.ts — declared
 * locally (not imported) so this file compiles unchanged in both repos.
 * Only the columns the agent consumes are listed.
 */
export interface ColdtraceReadingRow {
  equipment_id: string;
  temperature: number;
  compressor_state: 'running' | 'unstable' | 'stopped';
  recorded_at: string;
  /** Agent does not analyse these yet — must not be silently dropped (see collectUnsupportedInputs). */
  vibration?: number;
  power_kw?: number;
}

export interface ColdtraceEquipmentRow {
  id: string;
  code: string;
  warning_threshold: number;
  critical_threshold: number;
}

export type ColdtraceSeverity = 'warning' | 'critical';
export type ColdtraceAnomalyType = 'high_temperature' | 'abnormal_vibration' | 'compressor_failure' | 'power_anomaly';
export type ColdtraceRecommendationStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'in_progress'
  | 'completed'
  | 'verified_successful'
  | 'verified_failed';

/** Agent warning types the adapter cannot translate to a repo anomaly type. */
export const UNSUPPORTED_AGENT_WARNING_TYPES: WarningType[] = ['temperature_rising_trend'];

/**
 * Each backend row carries every metric for one timestamp; the agent wants
 * one metric per reading. Vibration and power are not analysed by the agent —
 * collectUnsupportedInputs reports them instead of dropping them silently.
 */
export function toSimulatedReadings(rows: ColdtraceReadingRow[]): SimulatedReading[] {
  return rows.flatMap((row) => [
    {
      equipmentId: row.equipment_id,
      timestamp: row.recorded_at,
      metric: 'temperature' as const,
      temperatureC: row.temperature,
    },
    {
      equipmentId: row.equipment_id,
      timestamp: row.recorded_at,
      metric: 'compressor_status' as const,
      compressorStatus: row.compressor_state,
    },
  ]);
}

export function equipmentToLimits(equipment: ColdtraceEquipmentRow[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const eq of equipment) map[eq.id] = eq.warning_threshold;
  return map;
}

export function equipmentToThresholds(
  equipment: ColdtraceEquipmentRow[],
): Record<string, { warning: number; critical: number }> {
  const map: Record<string, { warning: number; critical: number }> = {};
  for (const eq of equipment) map[eq.id] = { warning: eq.warning_threshold, critical: eq.critical_threshold };
  return map;
}

/** True when the analysis contains warnings the agent cannot map to repo anomaly types. */
export function hasUnsupportedWarnings(result: AnalysisResult): boolean {
  return result.warnings.some((w) => UNSUPPORTED_AGENT_WARNING_TYPES.includes(w.type));
}

/**
 * Lists agent inputs the integration does not support yet. The backend must
 * surface this (e.g. log or incident note) so nothing is silently discarded.
 */
export function collectUnsupportedInputs(
  rows: ColdtraceReadingRow[],
  result: AnalysisResult,
): string[] {
  const notes: string[] = [];
  const withVibration = rows.filter((r) => typeof r.vibration === 'number').length;
  const withPower = rows.filter((r) => typeof r.power_kw === 'number').length;
  if (withVibration > 0) {
    notes.push(`${withVibration} reading row(s) carried vibration values; the agent does not analyse vibration yet.`);
  }
  if (withPower > 0) {
    notes.push(`${withPower} reading row(s) carried power_kw values; the agent does not analyse power draw yet.`);
  }
  const unmapped = new Set(result.warnings.filter((w) => UNSUPPORTED_AGENT_WARNING_TYPES.includes(w.type)).map((w) => w.type));
  for (const type of unmapped) {
    notes.push(`Warning type "${type}" has no matching coldtrace anomaly type and was reported for human review only.`);
  }
  return notes;
}

export function mapSeverity(severity: Severity): ColdtraceSeverity {
  return severity === 'low' || severity === 'medium' ? 'warning' : 'critical';
}

export function mapAnomalyType(type: WarningType): ColdtraceAnomalyType | null {
  if (type === 'compressor_abnormal') return 'compressor_failure';
  if (type === 'temperature_above_threshold') return 'high_temperature';
  return null;
}

export interface ColdtraceIncidentInsert {
  equipment_id: string;
  anomaly_type: ColdtraceAnomalyType;
  severity: ColdtraceSeverity;
  description: string;
  status: 'open';
  detected_at: string;
  trigger_readings: Record<string, string[]>;
}

export function toIncidentInserts(result: AnalysisResult): ColdtraceIncidentInsert[] {
  const inserts: ColdtraceIncidentInsert[] = [];
  for (const { incident } of result.incidents) {
    const mapped = incident.warnings
      .map((w) => ({ mappedType: mapAnomalyType(w.type), warning: w }))
      .filter((entry): entry is { mappedType: ColdtraceAnomalyType; warning: typeof incident.warnings[number] } =>
        entry.mappedType !== null);
    if (mapped.length === 0) continue;

    const primary = mapped[0];
    inserts.push({
      equipment_id: incident.equipmentId,
      anomaly_type: primary.mappedType,
      severity: mapSeverity(incident.severity),
      description: incident.summary,
      status: 'open',
      detected_at: incident.detectedAt,
      trigger_readings: Object.fromEntries(
        mapped.map((entry) => [entry.warning.type, entry.warning.evidence]),
      ),
    });
  }
  return inserts;
}

export interface ColdtraceRecommendationInsert {
  incident_index: number;
  recommended_action: string;
  reasoning: string;
  current_evidence: { currentObservations: string[]; historicalParallels: string[]; pastInterventionOutcomes: string[] };
  historical_experience: { retrieved: number; successful: number; failed: number } | null;
  status: 'pending_review';
}

export function toRecommendationInserts(result: AnalysisResult): ColdtraceRecommendationInsert[] {
  const inserts: ColdtraceRecommendationInsert[] = [];
  result.incidents.forEach(({ historicalContext, recommendations }, incident_index) => {
    for (const rec of recommendations) {
      inserts.push({
        incident_index,
        recommended_action: rec.action,
        reasoning: rec.reasoning,
        current_evidence: rec.evidenceChain,
        historical_experience:
          rec.basis === 'memory_based'
            ? {
                retrieved: historicalContext.length,
                successful: historicalContext.filter((e) => e.intervention.outcome === 'resolved').length,
                failed: historicalContext.filter((e) => e.intervention.outcome === 'failed').length,
              }
            : null,
        status: 'pending_review',
      });
    }
  });
  return inserts;
}
