import type { CreateCommitmentInput } from "../../db/repositories/commitments";
import type { CreateDecisionInput } from "../../db/repositories/decisions";
import type { CreateMemoryInput, Memory, UpdateMemoryInput } from "../../db/repositories/memory";
import type { Queryable } from "../../db/repositories/types";

export const MEMORY_TYPES = [
  "personal_character",
  "founder_character",
  "current_state",
  "cosmicq_company",
  "decision",
  "commitment",
  "blindspot",
  "preference",
  "belief"
] as const;

export type MemoryType = typeof MEMORY_TYPES[number];

export const MEMORY_STATUSES = ["active", "outdated", "needs_review"] as const;

export type MemoryStatus = typeof MEMORY_STATUSES[number];

export interface MemorySearchOptions {
  memoryType?: MemoryType;
  status?: MemoryStatus;
  limit?: number;
}

export interface MemorySummaryOptions {
  memoryTypes?: MemoryType[];
  limitPerType?: number;
  includeNeedsReview?: boolean;
}

export interface MemoryRepository {
  createMemory(db: Queryable, input: CreateMemoryInput): Promise<Memory>;
  updateMemory(db: Queryable, id: string, input: UpdateMemoryInput): Promise<Memory | null>;
  getMemoryById(db: Queryable, id: string): Promise<Memory | null>;
  listMemoryByType(db: Queryable, memoryType: string): Promise<Memory[]>;
  listActiveMemory(db: Queryable): Promise<Memory[]>;
  markMemoryOutdated(db: Queryable, id: string): Promise<Memory | null>;
}

export interface MemorySideEffectRepository {
  createCommitment(db: Queryable, input: CreateCommitmentInput): Promise<unknown>;
  createDecision(db: Queryable, input: CreateDecisionInput): Promise<unknown>;
}

export function isMemoryType(value: string): value is MemoryType {
  return (MEMORY_TYPES as readonly string[]).includes(value);
}

export function isMemoryStatus(value: string): value is MemoryStatus {
  return (MEMORY_STATUSES as readonly string[]).includes(value);
}
