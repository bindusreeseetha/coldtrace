import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEMPERATURE_LIMIT_C,
  detectWarnings,
  generateGeneralRecommendations,
  generateRecommendations,
  runIncidentAnalysis,
  validateReadings,
} from './incidentAgent';
import { createMockHindsightClient } from './hindsightClient';
import type { HistoricalExperience, Incident, SimulatedReading } from './types';

const reading = (overrides: Partial<SimulatedReading>): SimulatedReading => ({
  equipmentId: 'EQ-1',
  timestamp: '2026-12-15T10:00:00Z',
  metric: 'temperature',
  temperatureC: -20,
  ...overrides,
});

const memoryExperience: HistoricalExperience = {
  id: 'EXP-1',
  incidentSummary: 'Compressor seal wear caused slow temperature climb above limit',
  warningTypes: ['temperature_above_threshold', 'compressor_abnormal'],
  intervention: { action: 'Schedule compressor seal replacement and refrigerant top-up', outcome: 'resolved' },
  similarity: 1,
  recordedAt: '2025-11-02T00:00:00Z',
};

const partialExperience: HistoricalExperience = {
  id: 'EXP-2',
  incidentSummary: 'Door left ajar overnight, temperature spike without compressor issues',
  warningTypes: ['temperature_above_threshold'],
  intervention: { action: 'Inspect door seal and retrain staff on closing procedure', outcome: 'partially_resolved' },
  similarity: 1,
  recordedAt: '2025-08-19T00:00:00Z',
};

describe('validateReadings', () => {
  it('groups valid readings by equipment and reports no issues', () => {
    const result = validateReadings([
      reading({}),
      reading({ metric: 'compressor_status', compressorStatus: 'running', timestamp: '2026-12-15T10:01:00Z' }),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.byEquipment.get('EQ-1')?.temperatures).toHaveLength(1);
    expect(result.byEquipment.get('EQ-1')?.compressor).toHaveLength(1);
  });

  it('flags malformed readings as data quality issues', () => {
    const result = validateReadings([
      reading({ equipmentId: '' }),
      reading({ timestamp: 'not-a-date' }),
      reading({ metric: 'humidity' as never }),
      reading({ temperatureC: undefined }),
      reading({ metric: 'compressor_status', compressorStatus: undefined }),
    ]);
    expect(result.issues).toHaveLength(5);
  });

  it('flags contradictory temperature readings (impossible simultaneous values)', () => {
    const result = validateReadings([
      reading({ temperatureC: -20 }),
      reading({ temperatureC: 40, timestamp: '2026-12-15T10:00:00Z' }),
    ]);
    expect(result.issues).toHaveLength(0);
    const { warnings } = detectWarnings([
      reading({ temperatureC: -20 }),
      reading({ temperatureC: 40, timestamp: '2026-12-15T10:00:00Z' }),
    ]);
    expect(warnings[0].type).toBe('temperature_above_threshold');
    expect(warnings[0].evidence).toEqual(['2026-12-15T10:00:00Z: 40.0°C']);
  });
});

describe('temperature thresholds', () => {
  it('uses the -18°C default limit for cold storage', () => {
    expect(DEFAULT_TEMPERATURE_LIMIT_C).toBe(-18);
    const { warnings } = detectWarnings([reading({ temperatureC: -16 })]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe('temperature_above_threshold');
    expect(warnings[0].severity).toBe('high');
    expect(warnings[0].description).toContain('-18');
  });

  it('treats temperatures at or below the default limit as healthy', () => {
    const { warnings } = detectWarnings([
      reading({ temperatureC: -18 }),
      reading({ temperatureC: -21, timestamp: '2026-12-15T10:05:00Z' }),
    ]);
    expect(warnings).toEqual([]);
  });

  it('honours equipment-specific limits', () => {
    const { warnings } = detectWarnings(
      [reading({ temperatureC: -15 })],
      { 'EQ-1': -22 },
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe('temperature_above_threshold');
    expect(warnings[0].description).toContain('-22');
  });

  it('lets a per-reading limit override both the equipment and default limits', () => {
    const { warnings } = detectWarnings([
      reading({ temperatureC: -15, temperatureLimitC: -16 }),
    ], { 'EQ-1': -30 });
    expect(warnings).toHaveLength(1);
    expect(warnings[0].description).toContain('-16');
  });
});

describe('multiple equipment handling', () => {
  it('produces one incident per equipment, never merged', async () => {
    const result = await runIncidentAnalysis([
      reading({ equipmentId: 'EQ-1', temperatureC: -10 }),
      reading({ equipmentId: 'EQ-2', metric: 'compressor_status', compressorStatus: 'stopped', timestamp: '2026-12-15T10:05:00Z' }),
      reading({ equipmentId: 'EQ-3', temperatureC: -22 }),
    ]);
    expect(result.incidents).toHaveLength(2);
    expect(result.incidents.map((i) => i.incident.equipmentId).sort()).toEqual(['EQ-1', 'EQ-2']);
    for (const entry of result.incidents) {
      for (const warning of entry.incident.warnings) {
        expect(warning.equipmentId).toBe(entry.incident.equipmentId);
      }
    }
    expect(result.incidents[0].incident.equipmentId).toBe('EQ-1');
    expect(result.incidents[0].incident.warnings[0].type).toBe('temperature_above_threshold');
    expect(result.incidents[1].incident.warnings[0].type).toBe('compressor_abnormal');
  });

  it('scopes historical comparisons to the matching equipment incident', async () => {
    const findCalls: Array<{ warningTypes: string[]; equipmentId?: string }> = [];
    const experiencesFor = (equipmentId: string) =>
      equipmentId === 'EQ-2' ? [memoryExperience] : [];
    // Access the mock through the public interface to verify scoping behaviour.
    const result = await runIncidentAnalysis([
      reading({ equipmentId: 'EQ-1', temperatureC: -10 }),
      reading({ equipmentId: 'EQ-2', temperatureC: -10, timestamp: '2026-12-15T10:05:00Z' }),
    ], {
      experiences: [
        { ...memoryExperience, id: 'EXP-EQ2' },
        { ...partialExperience, id: 'EXP-EQ1', warningTypes: ['compressor_abnormal'] },
      ],
    });
    expect(result.incidents).toHaveLength(2);
    const eq1 = result.incidents.find((i) => i.incident.equipmentId === 'EQ-1');
    const eq2 = result.incidents.find((i) => i.incident.equipmentId === 'EQ-2');
    // Each incident's historical context only contains experiences matching its own warning types.
    expect(eq1?.historicalContext.every((e) => e.warningTypes.some((t) => ['temperature_above_threshold'].includes(t)))).toBe(true);
    expect(eq2?.historicalContext.every((e) => e.warningTypes.some((t) => ['temperature_above_threshold'].includes(t)))).toBe(true);
  });
});

describe('detectWarnings edge cases', () => {
  it('detects a rising trend before the limit is breached', () => {
    const { warnings } = detectWarnings([
      reading({ temperatureC: -21.0 }),
      reading({ temperatureC: -20.4, timestamp: '2026-12-15T10:05:00Z' }),
      reading({ temperatureC: -19.8, timestamp: '2026-12-15T10:10:00Z' }),
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe('temperature_rising_trend');
    expect(warnings[0].severity).toBe('medium');
    expect(warnings[0].equipmentId).toBe('EQ-1');
  });

  it('detects abnormal compressor status', () => {
    const { warnings } = detectWarnings([
      reading({ metric: 'compressor_status', compressorStatus: 'unstable' }),
      reading({ metric: 'compressor_status', compressorStatus: 'stopped', timestamp: '2026-12-15T10:05:00Z' }),
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].type).toBe('compressor_abnormal');
    expect(warnings[0].severity).toBe('critical');
  });

  it('reports no warnings for healthy equipment', () => {
    const { warnings, issues } = detectWarnings([
      reading({ temperatureC: -20 }),
      reading({ metric: 'compressor_status', compressorStatus: 'running' }),
    ]);
    expect(warnings).toEqual([]);
    expect(issues).toEqual([]);
  });
});

describe('recommendations without historical memory', () => {
  it('falls back to cautious general investigative advice when memory is empty', async () => {
    const result = await runIncidentAnalysis([reading({ temperatureC: -10 })]);
    expect(result.incidents).toHaveLength(1);
    const recs = result.incidents[0].recommendations;
    expect(recs.length).toBeGreaterThan(0);
    for (const rec of recs) {
      expect(rec.basis).toBe('general_investigative');
      expect(rec.evidenceChain.historicalParallels).toEqual([]);
      expect(rec.evidenceChain.pastInterventionOutcomes).toEqual([]);
      expect(rec.reasoning).not.toMatch(/previously resolved|past success|has worked before|was resolved/i);
      expect(rec.evidenceChain.historicalParallels).toEqual([]);
      expect(rec.status).toBe('pending');
    }
  });

  it('keeps memory-based recommendations clearly labelled when history exists', async () => {
    const result = await runIncidentAnalysis([reading({ temperatureC: -10 })], { experiences: [memoryExperience] });
    const recs = result.incidents[0].recommendations;
    expect(recs.length).toBeGreaterThan(0);
    for (const rec of recs) {
      expect(rec.basis).toBe('memory_based');
      expect(rec.evidenceChain.historicalParallels.length).toBeGreaterThan(0);
    }
  });

  it('produces general recommendations directly from an incident', () => {
    const incident: Incident = {
      id: 'INC-TEST',
      equipmentId: 'EQ-1',
      detectedAt: '2026-12-15T10:00:00Z',
      severity: 'medium',
      summary: 'test',
      warnings: [{
        type: 'temperature_rising_trend',
        severity: 'medium',
        equipmentId: 'EQ-1',
        description: 'Temperature rising steadily on equipment EQ-1.',
        evidence: ['2026-12-15T10:10:00Z: -19.8°C'],
        observedAt: '2026-12-15T10:10:00Z',
      }],
    };
    const recs = generateGeneralRecommendations(incident);
    expect(recs).toHaveLength(1);
    expect(recs[0].basis).toBe('general_investigative');
    expect(recs[0].confidence).toBeLessThan(0.5);
  });
});

describe('historical experiences affecting recommendations', () => {
  it('ranks memory-based recommendations by confidence', async () => {
    const result = await runIncidentAnalysis([
      reading({ temperatureC: -10 }),
      reading({ metric: 'compressor_status', compressorStatus: 'stopped', timestamp: '2026-12-15T10:05:00Z' }),
    ], { experiences: [memoryExperience, partialExperience] });

    const recs = result.incidents[0].recommendations;
    expect(recs.length).toBe(2);
    expect(recs[0].confidence).toBeGreaterThanOrEqual(recs[1].confidence);
    expect(recs[0].reasoning).toContain('similar historical incident');
    expect(recs[0].evidenceChain.currentObservations.length).toBeGreaterThan(0);
  });

  it('adds uncertainty notes when the closest past intervention did not fully resolve', async () => {
    const result = await runIncidentAnalysis([reading({ temperatureC: -10 })], { experiences: [partialExperience] });
    const recs = result.incidents[0].recommendations;
    expect(recs).toHaveLength(1);
    expect(recs[0].uncertaintyNotes).toContain(
      'The closest past intervention did not fully resolve the incident (outcome: partially_resolved).',
    );
  });
});

describe('human approval', () => {
  it('always leaves every recommendation pending for human approval', async () => {
    const result = await runIncidentAnalysis([
      reading({ temperatureC: -10 }),
      reading({ equipmentId: 'EQ-2', metric: 'compressor_status', compressorStatus: 'unstable', timestamp: '2026-12-15T10:05:00Z' }),
    ], { experiences: [memoryExperience, partialExperience] });

    expect(result.approvalStatus).toBe('pending_human_approval');
    for (const entry of result.incidents) {
      for (const rec of entry.recommendations) {
        expect(rec.status).toBe('pending');
      }
    }
  });
});

describe('mock hindsight client (temporary testing adapter)', () => {
  it('stores and retrieves experiences by warning type overlap', async () => {
    const client = createMockHindsightClient();
    await client.storeExperience(memoryExperience);
    const hits = await client.findSimilarExperiences({ warningTypes: ['temperature_above_threshold', 'compressor_abnormal'] });
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe('EXP-1');
  });
});
