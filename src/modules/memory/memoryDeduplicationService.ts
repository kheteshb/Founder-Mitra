import type { Memory } from "../../db/repositories/memory";
import type { MemoryCandidate } from "./memoryExtractionTypes";

export interface MemoryDeduplicationResult {
  candidate: MemoryCandidate;
  duplicateMemory?: Memory;
  conflictMemory?: Memory;
}

export class MemoryDeduplicationService {
  public deduplicate(candidate: MemoryCandidate, existingMemories: Memory[]): MemoryDeduplicationResult {
    const exactTitleDuplicate = existingMemories.find(
      (memory) =>
        memory.memoryType === candidate.memoryType &&
        normalizeText(memory.title) === normalizeText(candidate.title)
    );

    if (exactTitleDuplicate) {
      return {
        candidate: {
          ...candidate,
          suggestedAction: "update",
          possibleDuplicateMemoryId: exactTitleDuplicate.id
        },
        duplicateMemory: exactTitleDuplicate
      };
    }

    const broadSingletonMemory = findBroadSingletonMemory(candidate, existingMemories);

    if (broadSingletonMemory) {
      return {
        candidate: {
          ...candidate,
          suggestedAction: "update",
          possibleDuplicateMemoryId: broadSingletonMemory.id
        },
        duplicateMemory: broadSingletonMemory
      };
    }

    const similarMemory = existingMemories.find((memory) => {
      const titleSimilarity = jaccardSimilarity(memory.title, candidate.title);
      const contentSimilarity = jaccardSimilarity(memory.content, candidate.content);
      const threshold = memory.memoryType === candidate.memoryType ? 0.48 : 0.68;
      return Math.max(titleSimilarity, contentSimilarity) >= threshold;
    });

    if (similarMemory) {
      return {
        candidate: {
          ...candidate,
          suggestedAction: similarMemory.memoryType === candidate.memoryType ? "update" : "create",
          status: similarMemory.memoryType === candidate.memoryType ? candidate.status : "needs_review",
          possibleDuplicateMemoryId: similarMemory.memoryType === candidate.memoryType ? similarMemory.id : undefined
        },
        duplicateMemory: similarMemory.memoryType === candidate.memoryType ? similarMemory : undefined,
        conflictMemory: similarMemory.memoryType === candidate.memoryType ? undefined : similarMemory
      };
    }

    return { candidate };
  }
}

function findBroadSingletonMemory(candidate: MemoryCandidate, existingMemories: Memory[]): Memory | undefined {
  if (candidate.memoryType === "current_state") {
    return existingMemories
      .filter((memory) => memory.memoryType === "current_state")
      .sort((left, right) => right.importanceScore - left.importanceScore)[0];
  }

  if (candidate.memoryType === "cosmicq_company") {
    const candidateTokens = tokenize(candidate.title);
    return existingMemories.find((memory) => {
      if (memory.memoryType !== "cosmicq_company") {
        return false;
      }

      const memoryTokens = new Set(tokenize(`${memory.title} ${memory.content}`));
      return candidateTokens.some((token) => memoryTokens.has(token));
    });
  }

  return undefined;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/[^\p{Letter}\p{Number}\s]/gu, "").replace(/\s+/gu, " ");
}

function jaccardSimilarity(left: string, right: string): number {
  const leftTokens = new Set(tokenize(left));
  const rightTokens = new Set(tokenize(right));

  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }

  let intersection = 0;

  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      intersection += 1;
    }
  }

  const union = new Set([...leftTokens, ...rightTokens]).size;
  return intersection / union;
}

function tokenize(value: string): string[] {
  return normalizeText(value).split(" ").filter((token) => token.length > 2);
}
