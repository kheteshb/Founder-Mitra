import type { Memory } from "../../db/repositories/memory";
import type { ModelMessage } from "../models";
import type { MemoryStatus, MemoryType } from "./memoryTypes";

export type MemorySuggestedAction = "create" | "update" | "ignore";

export interface MemoryCandidate {
  memoryType: MemoryType;
  title: string;
  content: string;
  importanceScore: number;
  confidenceScore: number;
  status: Extract<MemoryStatus, "active" | "needs_review">;
  shouldStore: boolean;
  reason: string;
  suggestedAction: MemorySuggestedAction;
  possibleDuplicateMemoryId?: string;
}

export interface RawMemoryCandidate {
  memory_type?: unknown;
  title?: unknown;
  content?: unknown;
  importance_score?: unknown;
  confidence_score?: unknown;
  status?: unknown;
  should_store?: unknown;
  reason?: unknown;
  suggested_action?: unknown;
  possible_duplicate_memory_id?: unknown;
}

export interface MemoryExtractionModelOutput {
  candidates?: RawMemoryCandidate[];
}

export interface ExtractMemoryCandidatesInput {
  conversationId?: string;
  messages: ModelMessage[];
  existingRelevantMemories?: Memory[];
}

export interface ProcessConversationForMemoryInput extends ExtractMemoryCandidatesInput {
  dryRun?: boolean;
  apply?: boolean;
  sourceMessageId?: string;
}

export interface MemoryProcessingReport {
  candidatesCount: number;
  createdCount: number;
  updatedCount: number;
  ignoredCount: number;
  needsReviewCount: number;
  createdMemoryIds: string[];
  updatedMemoryIds: string[];
  ignoredReasons: string[];
  commitmentsCreatedCount?: number;
  decisionsCreatedCount?: number;
  candidates: MemoryCandidate[];
}
