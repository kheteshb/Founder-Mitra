import { listChunksForPersonaCategory } from "../../db/repositories/personaSourceChunks";
import type { PersonaSourceChunkRow } from "../../db/repositories/personaSourceChunks";
import type { Queryable } from "../../db/repositories/types";
import type {
  PersonaCategoryConfig,
  PersonaSourceSelectorRepository,
  SelectedPersonaChunk
} from "./personaGenerationTypes";

const DEFAULT_MAX_CHUNKS_PER_SOURCE = 4;

export class PersonaSourceSelector {
  private readonly db: Queryable;

  private readonly repository: PersonaSourceSelectorRepository;

  public constructor(db: Queryable, repository: PersonaSourceSelectorRepository = { listChunksForPersonaCategory }) {
    this.db = db;
    this.repository = repository;
  }

  public async selectChunks(
    config: PersonaCategoryConfig,
    maxChunks = config.maxChunks
  ): Promise<SelectedPersonaChunk[]> {
    const candidates = await this.repository.listChunksForPersonaCategory(this.db, {
      preferredTopicTags: config.preferredTopicTags,
      preferredSourceTypes: config.preferredSourceTypes,
      maxChunks
    });
    const maxPerSource = Math.min(DEFAULT_MAX_CHUNKS_PER_SOURCE, Math.max(1, Math.ceil(maxChunks / 4)));
    const ranked = candidates
      .map((candidate) => enrichCandidate(candidate, config))
      .sort(compareSelectedChunks);
    const selected: SelectedPersonaChunk[] = [];
    const countsBySource = new Map<string, number>();

    for (const chunk of ranked) {
      const count = countsBySource.get(chunk.sourceId) ?? 0;

      if (count >= maxPerSource) {
        continue;
      }

      selected.push(chunk);
      countsBySource.set(chunk.sourceId, count + 1);

      if (selected.length >= maxChunks) {
        break;
      }
    }

    return selected.sort((left, right) => {
      if (left.sourceId === right.sourceId) {
        return left.chunkIndex - right.chunkIndex;
      }

      return right.selectionScore - left.selectionScore;
    });
  }
}

function enrichCandidate(
  candidate: PersonaSourceChunkRow,
  config: PersonaCategoryConfig
): SelectedPersonaChunk {
  const normalizedPreferredTags = config.preferredTopicTags.map(normalizeTag);
  const normalizedTopicTags = candidate.topicTags.map(normalizeTag);
  const matchedTopicTags = candidate.topicTags.filter((tag) => normalizedPreferredTags.includes(normalizeTag(tag)));
  const tagScore = normalizedTopicTags.filter((tag) => normalizedPreferredTags.includes(tag)).length * 10;
  const corpusScore = candidate.includeInCorpus === "yes" ? 40 : candidate.includeInCorpus === "maybe" ? 10 : -100;
  const relevanceScore = candidate.relevanceScore ?? 0;
  const sourceTypeScore = candidate.sourceType && config.preferredSourceTypes.includes(candidate.sourceType) ? 8 : 0;
  const primaryScore = candidate.primaryOrSecondary === "primary" ? 6 : candidate.primaryOrSecondary === "secondary" ? 2 : 0;

  return {
    ...candidate,
    selectionScore: corpusScore + tagScore + relevanceScore + sourceTypeScore + primaryScore,
    matchedTopicTags
  };
}

function compareSelectedChunks(left: SelectedPersonaChunk, right: SelectedPersonaChunk): number {
  if (right.selectionScore !== left.selectionScore) {
    return right.selectionScore - left.selectionScore;
  }

  if (left.sourceId !== right.sourceId) {
    return left.sourceId.localeCompare(right.sourceId);
  }

  return left.chunkIndex - right.chunkIndex;
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}
