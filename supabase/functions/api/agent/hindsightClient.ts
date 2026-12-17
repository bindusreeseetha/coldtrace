import type { HistoricalExperience, WarningType } from './types.ts';

export interface HindsightQuery {
  warningTypes: WarningType[];
  /** Equipment the current incident belongs to; real integrations should scope results to it. */
  equipmentId?: string;
  limit?: number;
}

/**
 * The single agreed interface between the AI agent and Hindsight persistent
 * memory. This is the ONLY module in the project allowed to talk to Hindsight.
 *
 * The implementation below is a TEMPORARY TESTING ADAPTER (in-memory mock).
 * It exists only so the agent can run end-to-end until the real Hindsight API
 * contract is settled; it must be replaced by the real integration and never
 * treated as a production memory store.
 */
export interface HindsightClient {
  storeExperience(experience: HistoricalExperience): Promise<void>;
  findSimilarExperiences(query: HindsightQuery): Promise<HistoricalExperience[]>;
}

export function createMockHindsightClient(seedExperiences: HistoricalExperience[] = []): HindsightClient {
  const memory: HistoricalExperience[] = [...seedExperiences];

  return {
    async storeExperience(experience) {
      memory.push(experience);
    },

    async findSimilarExperiences({ warningTypes, limit = 5 }) {
      return memory
        .map((experience) => {
          const overlap = experience.warningTypes.filter((type) => warningTypes.includes(type)).length;
          const similarity = warningTypes.length === 0 ? 0 : overlap / warningTypes.length;
          return { experience, similarity };
        })
        .filter(({ similarity }) => similarity > 0)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, limit)
        .map(({ experience }) => experience);
    },
  };
}
