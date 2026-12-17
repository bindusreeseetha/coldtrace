import type {
  AnalysisResult,
  DetectedWarning,
  HistoricalExperience,
  Incident,
  IncidentAnalysis,
  Recommendation,
  Severity,
  SimulatedReading,
  WarningType,
} from './types.ts';

/** Cold-storage default upper temperature limit applied when no specific limit is supplied. */
export const DEFAULT_TEMPERATURE_LIMIT_C = -18;
/** Consecutive temperature readings, each rising by at least TREND_STEP_C, that count as a rising trend. */
const TREND_MIN_RISES = 2;
const TREND_STEP_C = 0.5;

export interface EquipmentLimits {
  /** Upper temperature limit in Celsius, keyed by equipment ID. */
  [equipmentId: string]: number;
}

/** Warning and critical temperature limits in Celsius, keyed by equipment ID. */
export interface ThresholdPair {
  warning: number;
  critical: number;
}

export interface TemperatureThresholds {
  /** Equipment-specific limits; overrides temperatureLimitsC when supplied. */
  [equipmentId: string]: ThresholdPair;
}

export interface RunAnalysisOptions {
  /** Equipment-specific upper temperature limits in Celsius, overriding the -18°C default. */
  temperatureLimitsC?: EquipmentLimits;
  /** Equipment-specific warning and critical limits; overrides temperatureLimitsC when supplied. */
  temperatureThresholds?: TemperatureThresholds;
  /** Historical experiences to compare against; when omitted, the temporary mock Hindsight adapter is used empty. */
  experiences?: HistoricalExperience[];
}

interface EquipmentBucket {
  temperatures: SimulatedReading[];
  compressor: SimulatedReading[];
}

interface ValidatedReadings {
  byEquipment: Map<string, EquipmentBucket>;
  issues: string[];
}

function limitFor(reading: SimulatedReading, limits: EquipmentLimits): number {
  if (typeof reading.temperatureLimitC === 'number') return reading.temperatureLimitC;
  if (typeof limits[reading.equipmentId] === 'number') return limits[reading.equipmentId];
  return DEFAULT_TEMPERATURE_LIMIT_C;
}

export function validateReadings(
  readings: SimulatedReading[],
  limits: EquipmentLimits = {},
): ValidatedReadings {
  const byEquipment = new Map<string, EquipmentBucket>();
  const issues: string[] = [];

  readings.forEach((reading, index) => {
    const label = `reading #${index + 1}`;
    if (!reading.equipmentId) {
      issues.push(`${label}: missing equipmentId — discarded.`);
      return;
    }
    if (!reading.timestamp || Number.isNaN(Date.parse(reading.timestamp))) {
      issues.push(`${label}: missing or unparseable timestamp — discarded.`);
      return;
    }
    if (reading.metric !== 'temperature' && reading.metric !== 'compressor_status') {
      issues.push(`${label}: unknown metric "${String(reading.metric)}" — discarded.`);
      return;
    }
    if (reading.metric === 'temperature' && typeof reading.temperatureC !== 'number') {
      issues.push(`${label}: temperature reading missing temperatureC value.`);
      return;
    }
    if (reading.metric === 'compressor_status' && !reading.compressorStatus) {
      issues.push(`${label}: compressor reading missing compressorStatus value.`);
      return;
    }

    const bucket = byEquipment.get(reading.equipmentId) ?? { temperatures: [], compressor: [] };
    if (reading.metric === 'temperature') bucket.temperatures.push(reading);
    else bucket.compressor.push(reading);
    byEquipment.set(reading.equipmentId, bucket);
  });

  return { byEquipment, issues };
}

function detectEquipmentWarnings(
  equipmentId: string,
  bucket: EquipmentBucket,
  limits: EquipmentLimits,
  thresholds: TemperatureThresholds = {},
): DetectedWarning[] {
  const warnings: DetectedWarning[] = [];
  const sorted = [...bucket.temperatures].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const lastObserved = sorted[sorted.length - 1]?.timestamp ?? '';
  const limit = sorted.length > 0 ? limitFor(sorted[0], limits) : DEFAULT_TEMPERATURE_LIMIT_C;
  const pair = thresholds[equipmentId];

  const aboveLimit = sorted.filter((r) => (r.temperatureC ?? 0) > limit);
  if (aboveLimit.length > 0) {
    const peak = Math.max(...aboveLimit.map((r) => r.temperatureC ?? 0));
    const last = aboveLimit[aboveLimit.length - 1];
    const severity = pair
      ? (peak > pair.critical ? 'critical' : 'high')
      : (peak > limit + 3 ? 'critical' : 'high');
    warnings.push({
      type: 'temperature_above_threshold',
      severity,
      equipmentId,
      description: `Temperature exceeded the ${limit}°C limit on equipment ${equipmentId} (peak ${peak.toFixed(1)}°C).`,
      evidence: aboveLimit.map((r) => `${r.timestamp}: ${r.temperatureC?.toFixed(1)}°C`),
      observedAt: last.timestamp,
    });
  }

  let rises = 0;
  let firstRiseIndex = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].temperatureC ?? 0;
    const curr = sorted[i].temperatureC ?? 0;
    if (curr - prev >= TREND_STEP_C) {
      if (rises === 0) firstRiseIndex = i - 1;
      rises++;
    } else {
      rises = 0;
    }
  }
  if (rises >= TREND_MIN_RISES && aboveLimit.length === 0) {
    warnings.push({
      type: 'temperature_rising_trend',
      equipmentId,
      severity: 'medium',
      description: `Temperature rising steadily on equipment ${equipmentId} (${rises} consecutive increases of ${TREND_STEP_C}°C or more) but still within the ${limit}°C limit.`,
      evidence: sorted.slice(firstRiseIndex).map((r) => `${r.timestamp}: ${r.temperatureC?.toFixed(1)}°C`),
      observedAt: lastObserved,
    });
  }

  const abnormalCompressor = bucket.compressor.filter((r) => r.compressorStatus !== 'running');
  if (abnormalCompressor.length > 0) {
    const last = abnormalCompressor[abnormalCompressor.length - 1];
    const hasError = abnormalCompressor.some((r) => r.compressorStatus === 'stopped');
    warnings.push({
      type: 'compressor_abnormal',
      severity: hasError ? 'critical' : 'medium',
      equipmentId,
      description: `Compressor on equipment ${equipmentId} reported abnormal state(s): ${[...new Set(abnormalCompressor.map((r) => r.compressorStatus))].join(', ')}.`,
      evidence: abnormalCompressor.map((r) => `${r.timestamp}: ${r.compressorStatus}`),
      observedAt: last.timestamp,
    });
  }

  return warnings;
}

export function detectWarnings(
  readings: SimulatedReading[],
  limits: EquipmentLimits = {},
  thresholds: TemperatureThresholds = {},
): { warnings: DetectedWarning[]; issues: string[] } {
  const { byEquipment, issues } = validateReadings(readings, limits);
  const warnings: DetectedWarning[] = [];
  for (const [equipmentId, bucket] of byEquipment) {
    warnings.push(...detectEquipmentWarnings(equipmentId, bucket, limits, thresholds));
  }
  return { warnings, issues };
}

const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function buildIncident(equipmentId: string, warnings: DetectedWarning[]): Incident | null {
  if (warnings.length === 0) return null;
  const severity = warnings.reduce<Severity>(
    (max, w) => (SEVERITY_RANK[w.severity] > SEVERITY_RANK[max] ? w.severity : max),
    'low',
  );
  const observedTimestamps = warnings.map((w) => w.observedAt).sort();
  const detectedAt = observedTimestamps[observedTimestamps.length - 1] || new Date().toISOString();

  return {
    id: `INC-${equipmentId}-${detectedAt}`,
    equipmentId,
    detectedAt,
    severity,
    summary: `${warnings.length} warning(s) detected: ${warnings.map((w) => w.type).join(', ')}.`,
    warnings,
  };
}

function similarityToCurrent(warningTypes: WarningType[], current: WarningType[]): number {
  if (current.length === 0) return 0;
  const overlap = warningTypes.filter((t) => current.includes(t)).length;
  return overlap / current.length;
}

function outcomeConfidence(outcome: 'resolved' | 'partially_resolved' | 'failed'): number {
  switch (outcome) {
    case 'resolved': return 0.85;
    case 'partially_resolved': return 0.6;
    case 'failed': return 0.3;
  }
}

interface GeneralPlaybookEntry {
  warningTypes: WarningType[];
  action: string;
  reasoning: string;
  confidence: number;
}

const GENERAL_PLAYBOOK: GeneralPlaybookEntry[] = [
  {
    warningTypes: ['temperature_above_threshold'],
    action: 'Dispatch a technician to verify the equipment, inspect door seals and airflow, and record findings before any repair is scheduled.',
    reasoning: 'Temperatures are above the safe limit. No comparable historical incident exists in memory, so the cause cannot be narrowed down; a cautious on-site inspection is the safest first step.',
    confidence: 0.4,
  },
  {
    warningTypes: ['temperature_rising_trend'],
    action: 'Increase monitoring frequency and have an operator visually check the equipment before the trend reaches the temperature limit.',
    reasoning: 'Temperature is climbing steadily but has not breached the limit. With no historical precedent in memory, early observation is the low-risk response.',
    confidence: 0.45,
  },
  {
    warningTypes: ['compressor_abnormal'],
    action: 'Have a qualified technician run a diagnostic on the compressor before the next production cycle; do not restart it without their assessment.',
    reasoning: 'The compressor reported a non-running state. Without matching historical experience, the safe course is a professional diagnostic rather than any corrective action.',
    confidence: 0.4,
  },
];

/**
 * Investigative recommendations generated purely from the detected warning
 * types when Hindsight has no matching experience. They are explicitly
 * cautious: they never reference historical incidents or claim past success,
 * and they carry a 'general_investigative' basis so the dashboard can show
 * them differently from memory-based advice.
 */
export function generateGeneralRecommendations(incident: Incident): Recommendation[] {
  const currentTypes = incident.warnings.map((w) => w.type);
  return GENERAL_PLAYBOOK.filter((entry) => entry.warningTypes.some((t) => currentTypes.includes(t)))
    .map((entry, i) => ({
      id: `REC-${incident.id}-GEN-${i + 1}`,
      action: entry.action,
      basis: 'general_investigative' as const,
      reasoning: `${entry.reasoning} Detected warning types: ${entry.warningTypes.filter((t) => currentTypes.includes(t)).join(', ')}.`,
      confidence: entry.confidence,
      uncertaintyNotes: [
        'No matching historical experience was found in Hindsight memory; this advice is based only on the current readings.',
        'The underlying cause is unknown and requires human investigation before any maintenance decision.',
      ],
      evidenceChain: {
        currentObservations: incident.warnings.map((w) => w.description),
        historicalParallels: [],
        pastInterventionOutcomes: [],
      },
      status: 'pending' as const,
    }));
}

export function generateRecommendations(incident: Incident, experiences: HistoricalExperience[]): Recommendation[] {
  const currentTypes = incident.warnings.map((w) => w.type);
  const recommendations: Recommendation[] = [];

  for (const experience of experiences) {
    const similarity = similarityToCurrent(experience.warningTypes, currentTypes);
    if (similarity === 0) continue;

    const base = outcomeConfidence(experience.intervention.outcome);
    const confidence = Math.round(base * similarity * 100) / 100;

    const uncertaintyNotes: string[] = [];
    if (similarity < 0.5) uncertaintyNotes.push('Historical incident only partially matches the current warning set.');
    if (experience.intervention.outcome !== 'resolved') {
      uncertaintyNotes.push(`The closest past intervention did not fully resolve the incident (outcome: ${experience.intervention.outcome}).`);
    }
    if (experiences.length < 3) {
      uncertaintyNotes.push('Few historical incidents are available; confidence is based on limited experience.');
    }

    recommendations.push({
      id: `REC-${incident.id}-${experience.id}`,
      action: experience.intervention.action,
      basis: 'memory_based',
      reasoning:
        `A similar historical incident ("${experience.incidentSummary}") was handled with "${experience.intervention.action}", ` +
        `${experience.intervention.outcome === 'resolved' ? 'which fully resolved it' : `with outcome: ${experience.intervention.outcome}`}. ` +
        `The current incident shares ${Math.round(similarity * 100)}% of its warning types with that incident.`,
      confidence,
      uncertaintyNotes,
      evidenceChain: {
        currentObservations: incident.warnings.map((w) => w.description),
        historicalParallels: [`${experience.recordedAt}: ${experience.incidentSummary}`],
        pastInterventionOutcomes: [
          `${experience.intervention.action} → ${experience.intervention.outcome}${experience.intervention.notes ? ` (${experience.intervention.notes})` : ''}`,
        ],
      },
      status: 'pending',
    });
  }

  return recommendations.sort((a, b) => b.confidence - a.confidence);
}

/**
 * Main entry point of the COLDTRACE AI agent.
 * Produces advisory output only: every recommendation is returned with
 * status 'pending' and the overall result is marked 'pending_human_approval'.
 * The agent never executes or controls equipment.
 */
export async function runIncidentAnalysis(
  readings: SimulatedReading[],
  options: RunAnalysisOptions = {},
): Promise<AnalysisResult> {
  const limits = options.temperatureLimitsC ?? {};
  const thresholds = options.temperatureThresholds ?? {};
  const { warnings, issues } = detectWarnings(readings, limits, thresholds);

  const byEquipment = new Map<string, DetectedWarning[]>();
  for (const warning of warnings) {
    const bucket = byEquipment.get(warning.equipmentId) ?? [];
    bucket.push(warning);
    byEquipment.set(warning.equipmentId, bucket);
  }

  // Temporary testing adapter; the real Hindsight integration replaces only this client.
  const { createMockHindsightClient } = await import('./hindsightClient.ts');
  const client = createMockHindsightClient(options.experiences ?? []);

  const incidentAnalyses: IncidentAnalysis[] = [];
  const allHistorical: HistoricalExperience[] = [];

  for (const [equipmentId, equipmentWarnings] of byEquipment) {
    const incident = buildIncident(equipmentId, equipmentWarnings);
    if (!incident) continue;

    const currentTypes = incident.warnings.map((w) => w.type);
    const historicalContext = await client.findSimilarExperiences({ warningTypes: currentTypes, equipmentId });
    const memoryBased = generateRecommendations(incident, historicalContext);
    const recommendations = memoryBased.length > 0
      ? memoryBased
      : generateGeneralRecommendations(incident);

    allHistorical.push(...historicalContext);
    incidentAnalyses.push({ incident, historicalContext, recommendations });
  }

  return {
    incidents: incidentAnalyses,
    warnings,
    dataQualityIssues: issues,
    approvalStatus: 'pending_human_approval',
  };
}
