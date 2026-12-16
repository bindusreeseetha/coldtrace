import { describe, expect, it } from 'vitest';
import {
  collectUnsupportedInputs,
  equipmentToLimits,
  equipmentToThresholds,
  hasUnsupportedWarnings,
  mapAnomalyType,
  mapSeverity,
  toIncidentInserts,
  toRecommendationInserts,
  toSimulatedReadings,
  UNSUPPORTED_AGENT_WARNING_TYPES,
} from './coldtrace';
import { analyzeColdtrace } from './analyzeColdtrace';
import type { ColdtraceEquipmentRow, ColdtraceReadingRow } from './coldtrace';
import type { AnalysisResult } from '../types';

const row = (overrides: Partial<ColdtraceReadingRow> = {}): ColdtraceReadingRow => ({
  equipment_id: 'eq-uuid-1',
  temperature: -16,
  compressor_state: 'unstable',
  recorded_at: '2026-12-16T10:00:00Z',
  ...overrides,
});

const equipment: ColdtraceEquipmentRow[] = [
  { id: 'eq-uuid-1', code: 'CU-01', warning_threshold: -18, critical_threshold: -14 },
  { id: 'eq-uuid-2', code: 'CU-02', warning_threshold: 6, critical_threshold: 10 },
];

describe('toSimulatedReadings', () => {
  it('splits each backend row into a temperature and a compressor reading', () => {
    const readings = toSimulatedReadings([row({})]);
    expect(readings).toHaveLength(2);
    expect(readings[0]).toMatchObject({
      equipmentId: 'eq-uuid-1',
      metric: 'temperature',
      temperatureC: -16,
      timestamp: '2026-12-16T10:00:00Z',
    });
    expect(readings[1]).toMatchObject({
      equipmentId: 'eq-uuid-1',
      metric: 'compressor_status',
      compressorStatus: 'unstable',
    });
  });
});

describe('threshold mapping', () => {
  it('maps warning and critical thresholds per equipment', () => {
    expect(equipmentToLimits(equipment)).toEqual({ 'eq-uuid-1': -18, 'eq-uuid-2': 6 });
    expect(equipmentToThresholds(equipment)).toEqual({
      'eq-uuid-1': { warning: -18, critical: -14 },
      'eq-uuid-2': { warning: 6, critical: 10 },
    });
  });
});

describe('value mappings', () => {
  it('preserves the repo severity values', () => {
    expect(mapSeverity('medium')).toBe('warning');
    expect(mapSeverity('low')).toBe('warning');
    expect(mapSeverity('high')).toBe('critical');
    expect(mapSeverity('critical')).toBe('critical');
  });

  it('preserves the repo anomaly types', () => {
    expect(mapAnomalyType('temperature_above_threshold')).toBe('high_temperature');
    expect(mapAnomalyType('compressor_abnormal')).toBe('compressor_failure');
    expect(mapAnomalyType('temperature_rising_trend')).toBeNull();
  });
});

describe('unsupported agent inputs', () => {
  it('flags vibration and power instead of discarding them silently', () => {
    const rows = [row({ vibration: 0.8, power_kw: 4.2 })];
    const emptyResult = { warnings: [] } as unknown as AnalysisResult;
    const notes = collectUnsupportedInputs(rows, emptyResult);
    expect(notes.some((n) => n.includes('vibration'))).toBe(true);
    expect(notes.some((n) => n.includes('power_kw'))).toBe(true);
  });

  it('flags unmappable warning types and detects them in results', () => {
    const result = {
      warnings: [{ type: 'temperature_rising_trend' }],
    } as unknown as AnalysisResult;
    expect(hasUnsupportedWarnings(result)).toBe(true);
    const notes = collectUnsupportedInputs([], result);
    expect(notes.some((n) => n.includes('temperature_rising_trend'))).toBe(true);
    expect(UNSUPPORTED_AGENT_WARNING_TYPES).toContain('temperature_rising_trend');
  });

  it('reports nothing for fully supported analyses', () => {
    const rows = [row({ vibration: undefined, power_kw: undefined, temperature: -20, compressor_state: 'running' })];
    const emptyResult = { warnings: [] } as unknown as AnalysisResult;
    expect(collectUnsupportedInputs(rows, emptyResult)).toEqual([]);
  });
});

describe('analyzeColdtrace end to end', () => {
  it('runs once and produces repo-shaped inserts with pending_review status', async () => {
    const result = await analyzeColdtrace({
      readingRows: [
        row({ temperature: -13, compressor_state: 'stopped', recorded_at: '2026-12-16T10:00:00Z' }),
        row({ temperature: -12.5, compressor_state: 'stopped', recorded_at: '2026-12-16T10:05:00Z' }),
      ],
      equipment,
    });

    expect(result.analysis.incidents).toHaveLength(1);
    expect(result.unsupportedInputs).toEqual([]);

    expect(result.incidentInserts).toHaveLength(1);
    const incident = result.incidentInserts[0];
    expect(incident).toMatchObject({
      equipment_id: 'eq-uuid-1',
      anomaly_type: 'high_temperature',
      severity: 'critical',
      status: 'open',
    });
    expect(incident.trigger_readings).toHaveProperty('temperature_above_threshold');

    expect(result.recommendationInserts.length).toBeGreaterThan(0);
    for (const rec of result.recommendationInserts) {
      expect(rec.status).toBe('pending_review');
      expect(rec.historical_experience).toBeNull();
      expect(rec.current_evidence.currentObservations.length).toBeGreaterThan(0);
    }
  });

  it('keeps recommendations pending across multiple equipment units', async () => {
    const result = await analyzeColdtrace({
      readingRows: [
        row({ temperature: -13 }),
        row({ equipment_id: 'eq-uuid-2', temperature: 9, compressor_state: 'running', recorded_at: '2026-12-16T10:00:00Z' }),
      ],
      equipment,
    });
    expect(result.analysis.incidents).toHaveLength(2);
    expect(result.incidentInserts).toHaveLength(2);
    expect(result.recommendationInserts.every((r) => r.status === 'pending_review')).toBe(true);
  });
});

describe('toIncidentInserts / toRecommendationInserts direct', () => {
  it('skips incidents with no mappable warnings', () => {
    const result = {
      incidents: [{
        incident: {
          id: 'INC-X',
          equipmentId: 'eq-uuid-1',
          detectedAt: '2026-12-16T10:00:00Z',
          severity: 'medium',
          summary: 'trend only',
          warnings: [{
            type: 'temperature_rising_trend',
            severity: 'medium',
            equipmentId: 'eq-uuid-1',
            description: 'rising',
            evidence: ['x'],
            observedAt: '2026-12-16T10:00:00Z',
          }],
        },
        historicalContext: [],
        recommendations: [],
      }],
      warnings: [],
      dataQualityIssues: [],
      approvalStatus: 'pending_human_approval',
    } as unknown as AnalysisResult;
    expect(toIncidentInserts(result)).toEqual([]);
    expect(toRecommendationInserts(result)).toEqual([]);
  });
});
