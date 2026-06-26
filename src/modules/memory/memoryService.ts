import {
  createMemory,
  getMemoryById,
  listActiveMemory,
  listMemoryByType,
  markMemoryOutdated,
  updateMemory
} from "../../db/repositories/memory";
import type { CreateMemoryInput, Memory, UpdateMemoryInput } from "../../db/repositories/memory";
import type { Queryable } from "../../db/repositories/types";
import type { MemoryRepository, MemorySearchOptions, MemorySummaryOptions, MemoryType } from "./memoryTypes";
import { MEMORY_TYPES } from "./memoryTypes";

const defaultMemoryRepository: MemoryRepository = {
  createMemory,
  updateMemory,
  getMemoryById,
  listMemoryByType,
  listActiveMemory,
  markMemoryOutdated
};

export interface MemoryServiceOptions {
  db: Queryable;
  repository?: MemoryRepository;
}

export class MemoryService {
  private readonly db: Queryable;

  private readonly repository: MemoryRepository;

  public constructor(options: MemoryServiceOptions) {
    this.db = options.db;
    this.repository = options.repository ?? defaultMemoryRepository;
  }

  public async createMemory(input: CreateMemoryInput): Promise<Memory> {
    return this.repository.createMemory(this.db, input);
  }

  public async updateMemory(id: string, input: UpdateMemoryInput): Promise<Memory | null> {
    return this.repository.updateMemory(this.db, id, input);
  }

  public async getMemoryById(id: string): Promise<Memory | null> {
    return this.repository.getMemoryById(this.db, id);
  }

  public async listMemoryByType(memoryType: MemoryType): Promise<Memory[]> {
    return this.repository.listMemoryByType(this.db, memoryType);
  }

  public async listActiveMemory(): Promise<Memory[]> {
    return this.repository.listActiveMemory(this.db);
  }

  public async listActiveMemoryByType(memoryType: MemoryType): Promise<Memory[]> {
    const memories = await this.repository.listMemoryByType(this.db, memoryType);
    return memories.filter((memory) => memory.status === "active");
  }

  public async markMemoryOutdated(id: string): Promise<Memory | null> {
    return this.repository.markMemoryOutdated(this.db, id);
  }

  public async searchMemory(query: string, options: MemorySearchOptions = {}): Promise<Memory[]> {
    const normalizedQuery = normalizeSearchText(query);
    const memories = await this.getSearchBase(options);

    return memories
      .filter((memory) => {
        if (options.status && memory.status !== options.status) {
          return false;
        }

        if (!normalizedQuery) {
          return true;
        }

        const searchable = normalizeSearchText(`${memory.title} ${memory.content}`);
        return searchable.includes(normalizedQuery);
      })
      .sort(compareMemoryForContext)
      .slice(0, options.limit ?? 20);
  }

  public async getMemorySummaryForContext(options: MemorySummaryOptions = {}): Promise<string> {
    const memoryTypes = options.memoryTypes ?? [...MEMORY_TYPES];
    const limitPerType = options.limitPerType ?? 5;
    const activeMemories = await this.repository.listActiveMemory(this.db);
    const needsReviewMemories = options.includeNeedsReview
      ? (await Promise.all(memoryTypes.map((type) => this.repository.listMemoryByType(this.db, type))))
          .flat()
          .filter((memory) => memory.status === "needs_review")
      : [];
    const memories = [...activeMemories, ...needsReviewMemories];
    const sections: string[] = [];

    for (const type of memoryTypes) {
      const typedMemories = memories
        .filter((memory) => memory.memoryType === type)
        .sort(compareMemoryForContext)
        .slice(0, limitPerType);

      if (typedMemories.length === 0) {
        continue;
      }

      sections.push(`## ${type}`);
      sections.push(...typedMemories.map((memory) => `- ${memory.title}: ${memory.content}`));
      sections.push("");
    }

    return sections.join("\n").trim();
  }

  private async getSearchBase(options: MemorySearchOptions): Promise<Memory[]> {
    if (options.memoryType) {
      return this.repository.listMemoryByType(this.db, options.memoryType);
    }

    if (options.status && options.status !== "active") {
      const allByType = await Promise.all(MEMORY_TYPES.map((type) => this.repository.listMemoryByType(this.db, type)));
      return allByType.flat();
    }

    return this.repository.listActiveMemory(this.db);
  }
}

function compareMemoryForContext(left: Memory, right: Memory): number {
  if (right.importanceScore !== left.importanceScore) {
    return right.importanceScore - left.importanceScore;
  }

  return right.updatedAt.getTime() - left.updatedAt.getTime();
}

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/gu, " ");
}
