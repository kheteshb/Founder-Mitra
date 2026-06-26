import { createCommitment } from "../../db/repositories/commitments";
import { createDecision } from "../../db/repositories/decisions";
import type { Memory } from "../../db/repositories/memory";
import type { Queryable } from "../../db/repositories/types";
import { createModelProvider, ModelProviderError } from "../models";
import type { ModelProvider } from "../models";
import { MemoryDeduplicationService } from "./memoryDeduplicationService";
import { buildMemoryExtractionPrompt } from "./memoryExtractionPromptBuilder";
import type {
  ExtractMemoryCandidatesInput,
  MemoryCandidate,
  MemoryExtractionModelOutput,
  MemoryProcessingReport,
  ProcessConversationForMemoryInput,
  RawMemoryCandidate
} from "./memoryExtractionTypes";
import { MemoryService } from "./memoryService";
import type { MemoryRepository, MemorySideEffectRepository, MemoryStatus, MemoryType } from "./memoryTypes";
import { isMemoryStatus, isMemoryType } from "./memoryTypes";

export interface MemoryExtractionServiceOptions {
  db?: Queryable;
  modelProvider?: ModelProvider;
  memoryRepository?: MemoryRepository;
  sideEffectRepository?: MemorySideEffectRepository;
  deduplicationService?: MemoryDeduplicationService;
}

const defaultSideEffectRepository: MemorySideEffectRepository = {
  createCommitment,
  createDecision
};

export class MemoryExtractionService {
  private readonly db?: Queryable;

  private readonly modelProvider: ModelProvider;

  private readonly memoryRepository?: MemoryRepository;

  private readonly sideEffectRepository: MemorySideEffectRepository;

  private readonly deduplicationService: MemoryDeduplicationService;

  public constructor(options: MemoryExtractionServiceOptions = {}) {
    this.db = options.db;
    this.modelProvider = options.modelProvider ?? createModelProvider();
    this.memoryRepository = options.memoryRepository;
    this.sideEffectRepository = options.sideEffectRepository ?? defaultSideEffectRepository;
    this.deduplicationService = options.deduplicationService ?? new MemoryDeduplicationService();
  }

  public async extractMemoryCandidates(input: ExtractMemoryCandidatesInput): Promise<MemoryCandidate[]> {
    const prompt = buildMemoryExtractionPrompt(input);
    const output = await this.modelProvider.generateStructured<MemoryExtractionModelOutput>({
      systemInstruction:
        "You extract conservative long-term memory candidates for a founder mentor system. Return strict JSON only.",
      messages: [{ role: "user", content: prompt }],
      schema: {
        type: "object",
        properties: {
          candidates: { type: "array" }
        },
        required: ["candidates"]
      },
      temperature: 0
    });
    const rawCandidates = Array.isArray(output.data.candidates) ? output.data.candidates : [];

    return rawCandidates.map(normalizeMemoryCandidate);
  }

  public async processConversationForMemory(
    input: ProcessConversationForMemoryInput
  ): Promise<MemoryProcessingReport> {
    const existingMemories = input.existingRelevantMemories ?? (await this.createMemoryService().listActiveMemory());
    const extractedCandidates = await this.extractMemoryCandidates({
      conversationId: input.conversationId,
      messages: input.messages,
      existingRelevantMemories: existingMemories
    });
    const deduplicatedCandidates = extractedCandidates.map((candidate) =>
      this.deduplicationService.deduplicate(candidate, existingMemories).candidate
    );
    const report: MemoryProcessingReport = {
      candidatesCount: deduplicatedCandidates.length,
      createdCount: 0,
      updatedCount: 0,
      ignoredCount: 0,
      needsReviewCount: deduplicatedCandidates.filter((candidate) => candidate.status === "needs_review").length,
      createdMemoryIds: [],
      updatedMemoryIds: [],
      ignoredReasons: [],
      commitmentsCreatedCount: 0,
      decisionsCreatedCount: 0,
      candidates: deduplicatedCandidates
    };
    const shouldApply = Boolean(input.apply) && !input.dryRun;

    for (const candidate of deduplicatedCandidates) {
      if (!candidate.shouldStore || candidate.suggestedAction === "ignore") {
        report.ignoredCount += 1;
        report.ignoredReasons.push(candidate.reason || `${candidate.title}: ignored`);
        continue;
      }

      if (!shouldApply) {
        if (candidate.suggestedAction === "update" && candidate.possibleDuplicateMemoryId) {
          report.updatedCount += 1;
        } else {
          report.createdCount += 1;
        }
        continue;
      }

      const memoryService = this.createMemoryService();

      if (candidate.suggestedAction === "update" && candidate.possibleDuplicateMemoryId) {
        const updated = await memoryService.updateMemory(candidate.possibleDuplicateMemoryId, {
          title: candidate.title,
          content: candidate.content,
          importanceScore: candidate.importanceScore,
          confidenceScore: candidate.confidenceScore,
          status: candidate.status,
          sourceConversationId: input.conversationId ?? null,
          metadataJson: {
            extraction_reason: candidate.reason,
            suggested_action: candidate.suggestedAction,
            source_message_ids: input.sourceMessageId ? [input.sourceMessageId] : [],
            created_from_runtime: true
          }
        });

        if (updated) {
          report.updatedCount += 1;
          report.updatedMemoryIds.push(updated.id);
        }
        continue;
      }

      const created = await memoryService.createMemory({
        memoryType: candidate.memoryType,
        title: candidate.title,
        content: candidate.content,
        importanceScore: candidate.importanceScore,
        confidenceScore: candidate.confidenceScore,
        status: candidate.status,
        sourceConversationId: input.conversationId ?? null,
        metadataJson: {
          extraction_reason: candidate.reason,
          suggested_action: candidate.suggestedAction,
          source_message_ids: input.sourceMessageId ? [input.sourceMessageId] : [],
          created_from_runtime: true
        }
      });
      report.createdCount += 1;
      report.createdMemoryIds.push(created.id);
      const sideEffect = await this.createSideEffectForCandidate(candidate, input.sourceMessageId, input.conversationId);

      if (sideEffect === "commitment") {
        report.commitmentsCreatedCount = (report.commitmentsCreatedCount ?? 0) + 1;
      }

      if (sideEffect === "decision") {
        report.decisionsCreatedCount = (report.decisionsCreatedCount ?? 0) + 1;
      }
    }

    return report;
  }

  private createMemoryService(): MemoryService {
    return new MemoryService({
      db: this.requireDb(),
      repository: this.memoryRepository
    });
  }

  private async createSideEffectForCandidate(
    candidate: MemoryCandidate,
    sourceMessageId?: string,
    sourceConversationId?: string
  ): Promise<"commitment" | "decision" | undefined> {
    const db = this.requireDb();

    if (candidate.memoryType === "commitment") {
      await this.sideEffectRepository.createCommitment(db, {
        title: candidate.title,
        description: candidate.content,
        status: "open",
        createdFromMessageId: sourceMessageId ?? null,
        metadataJson: {
          created_from_memory_extraction: true,
          source_conversation_id: sourceConversationId,
          source_message_id: sourceMessageId,
          confidence_score: candidate.confidenceScore,
          vague_due_date: extractVagueDueDate(candidate.content)
        }
      });
      return "commitment";
    }

    if (candidate.memoryType === "decision") {
      await this.sideEffectRepository.createDecision(db, {
        title: candidate.title,
        context: candidate.reason,
        decision: candidate.content,
        status: candidate.status === "needs_review" ? "open" : "decided",
        createdFromMessageId: sourceMessageId ?? null,
        metadataJson: {
          created_from_memory_extraction: true,
          source_conversation_id: sourceConversationId,
          source_message_id: sourceMessageId,
          confidence_score: candidate.confidenceScore
        }
      });
      return "decision";
    }

    return undefined;
  }

  private requireDb(): Queryable {
    if (!this.db) {
      throw new Error("Database connection is required for memory extraction processing.");
    }

    return this.db;
  }
}

function extractVagueDueDate(content: string): string | undefined {
  const normalized = content.toLowerCase();
  const vagueTerms = ["tonight", "tomorrow", "this week", "next week", "soon"];
  return vagueTerms.find((term) => normalized.includes(term));
}

export function normalizeMemoryCandidate(raw: RawMemoryCandidate): MemoryCandidate {
  const memoryType = normalizeRequiredString(raw.memory_type, "memory_type");
  const title = normalizeRequiredString(raw.title, "title");
  const content = normalizeRequiredString(raw.content, "content");
  const reason = normalizeRequiredString(raw.reason, "reason");
  const suggestedAction = normalizeSuggestedAction(raw.suggested_action);
  const importanceScore = normalizeIntegerRange(raw.importance_score, "importance_score", 1, 10);
  const confidenceScore = normalizeNumberRange(raw.confidence_score, "confidence_score", 0, 1);
  const shouldStore = typeof raw.should_store === "boolean" ? raw.should_store : Boolean(raw.should_store);
  let status = normalizeStatus(raw.status);

  if (!isMemoryType(memoryType)) {
    throw new ModelProviderError(`Invalid memory_type "${memoryType}" returned by model.`);
  }

  if (confidenceScore < 0.5 && shouldStore) {
    status = "needs_review";
  }

  return {
    memoryType,
    title,
    content,
    importanceScore,
    confidenceScore,
    status,
    shouldStore,
    reason,
    suggestedAction: shouldStore ? suggestedAction : "ignore",
    possibleDuplicateMemoryId: normalizeOptionalString(raw.possible_duplicate_memory_id)
  };
}

function normalizeRequiredString(value: unknown, fieldName: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";

  if (!normalized) {
    throw new ModelProviderError(`Memory candidate field "${fieldName}" is required.`);
  }

  return normalized;
}

function normalizeOptionalString(value: unknown): string | undefined {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || undefined;
}

function normalizeIntegerRange(value: unknown, fieldName: string, min: number, max: number): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ModelProviderError(`Memory candidate field "${fieldName}" must be an integer from ${min} to ${max}.`);
  }

  return parsed;
}

function normalizeNumberRange(value: unknown, fieldName: string, min: number, max: number): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new ModelProviderError(`Memory candidate field "${fieldName}" must be a number from ${min} to ${max}.`);
  }

  return parsed;
}

function normalizeStatus(value: unknown): Extract<MemoryStatus, "active" | "needs_review"> {
  const normalized = typeof value === "string" ? value.trim() : "active";

  if (!isMemoryStatus(normalized) || normalized === "outdated") {
    throw new ModelProviderError(`Invalid memory status "${normalized}" returned by model.`);
  }

  return normalized;
}

function normalizeSuggestedAction(value: unknown): "create" | "update" | "ignore" {
  const normalized = typeof value === "string" ? value.trim() : "create";

  if (normalized === "create" || normalized === "update" || normalized === "ignore") {
    return normalized;
  }

  throw new ModelProviderError(`Invalid suggested_action "${normalized}" returned by model.`);
}
