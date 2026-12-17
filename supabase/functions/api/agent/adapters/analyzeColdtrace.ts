import { runIncidentAnalysis } from '../incidentAgent.ts';
import type { HistoricalExperience } from '../types.ts';
import {
  collectUnsupportedInputs,
  equipmentToLimits,
  equipmentToThresholds,
  toIncidentInserts,
  toRecommendationInserts,
  toSimulatedReadings,
} from './coldtrace.ts';
import type { ColdtraceEquipmentRow, ColdtraceReadingRow } from './coldtrace.ts';

export interface AnalyzeColdtraceInput {
  readingRows: ColdtraceReadingRow[];
  equipment: ColdtraceEquipmentRow[];
  /** Supplied by the Hindsight integration; the agent stays memory-agnostic. */
  experiences?: HistoricalExperience[];
}

export interface AnalyzeColdtraceOutput {
  analysis: Awaited<ReturnType<typeof runIncidentAnalysis>>;
  incidentInserts: ReturnType<typeof toIncidentInserts>;
  recommendationInserts: ReturnType<typeof toRecommendationInserts>;
  /** Agent inputs the integration does not support yet — surface, never drop silently. */
  unsupportedInputs: string[];
}

/**
 * The single backend integration point for the COLDTRACE agent.
 * Converts backend rows into agent readings, runs the analysis exactly once,
 * and shapes the results into insert payloads for the backend to persist.
 * Human approval stays outside: inserted recommendations are 'pending_review'
 * and only the backend's review workflow changes their status afterwards.
 */
export async function analyzeColdtrace(input: AnalyzeColdtraceInput): Promise<AnalyzeColdtraceOutput> {
  const readings = toSimulatedReadings(input.readingRows);
  const analysis = await runIncidentAnalysis(readings, {
    temperatureLimitsC: equipmentToLimits(input.equipment),
    temperatureThresholds: equipmentToThresholds(input.equipment),
    experiences: input.experiences ?? [],
  });

  return {
    analysis,
    incidentInserts: toIncidentInserts(analysis),
    recommendationInserts: toRecommendationInserts(analysis),
    unsupportedInputs: collectUnsupportedInputs(input.readingRows, analysis),
  };
}
