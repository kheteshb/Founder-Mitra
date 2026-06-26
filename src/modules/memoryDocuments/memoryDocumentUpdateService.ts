import type { Queryable } from "../../db/repositories/types";
import {
  ModelProviderError,
  StructuredOutputParseError,
  createModelProvider,
  type ModelProvider
} from "../models";
import { buildMemoryDocumentUpdatePrompt } from "./memoryDocumentUpdatePromptBuilder";
import { MemoryDocumentService } from "./memoryDocumentService";
import { DEFAULT_MEMORY_OWNER_ID } from "./memoryDocumentTemplates";
import {
  MEMORY_DOCUMENT_TYPES,
  type MemoryDocument,
  type MemoryDocumentRepository,
  type MemoryDocumentType,
  type MemoryDocumentUpdate,
  type MemoryDocumentUpdateResult,
  type ProcessMemoryDocumentUpdateInput,
  type RawMemoryDocumentUpdate,
  type RawMemoryDocumentUpdateOutput
} from "./memoryDocumentTypes";

export interface MemoryDocumentUpdateServiceOptions {
  db: Queryable;
  modelProvider?: ModelProvider;
  memoryDocumentService?: MemoryDocumentService;
  repository?: MemoryDocumentRepository;
}

export class MemoryDocumentUpdateService {
  private readonly modelProvider: ModelProvider;

  private readonly memoryDocumentService: MemoryDocumentService;

  public constructor(options: MemoryDocumentUpdateServiceOptions) {
    this.modelProvider = options.modelProvider ?? createModelProvider();
    this.memoryDocumentService = options.memoryDocumentService ?? new MemoryDocumentService({
      db: options.db,
      repository: options.repository
    });
  }

  public async processConversationForMemoryDocuments(
    input: ProcessMemoryDocumentUpdateInput
  ): Promise<MemoryDocumentUpdateResult> {
    const ownerId = input.ownerId ?? DEFAULT_MEMORY_OWNER_ID;
    const currentDocuments = input.currentMemoryDocuments ?? await this.memoryDocumentService.getAllActiveMemoryDocuments(ownerId);
    const considered = currentDocuments.map((document) => document.memoryType);
    const deterministicUpdates = buildDeterministicIdentityOnboardingUpdates(input.latestMessages, currentDocuments);

    if (deterministicUpdates.length > 0) {
      const result: MemoryDocumentUpdateResult = {
        status: "updated",
        updates: deterministicUpdates,
        globalSummary: "Updated memory documents from explicit identity/project onboarding facts.",
        memoryTypesConsidered: considered,
        memoryTypesUpdated: deterministicUpdates.map((update) => update.memoryType),
        updatedDocumentIds: [],
        versionIds: []
      };

      if (input.apply !== false) {
        for (const update of deterministicUpdates) {
          const updated = await this.memoryDocumentService.updateMemoryDocument(
            update.memoryType,
            update.updatedMarkdown,
            update.changeSummary,
            input.conversationId,
            input.sourceMessageIds ?? [],
            ownerId
          );
          result.updatedDocumentIds.push(updated.document.id);
          result.versionIds.push(updated.versionId);
        }

        const log = await this.memoryDocumentService.createUpdateLog({
          conversationId: input.conversationId,
          status: "updated",
          memoryTypesConsidered: considered,
          memoryTypesUpdated: result.memoryTypesUpdated,
          updateSummary: result.globalSummary,
          rawModelOutput: null,
          metadataJson: {
            deterministic_identity_onboarding: true,
            updated_document_ids: result.updatedDocumentIds,
            version_ids: result.versionIds
          }
        });
        result.logId = log.id;
      }

      return result;
    }

    try {
      const prompt = buildMemoryDocumentUpdatePrompt({
        conversationId: input.conversationId,
        latestMessages: input.latestMessages,
        currentMemoryDocuments: currentDocuments
      });
      const output = await this.modelProvider.generateStructured<RawMemoryDocumentUpdateOutput>({
        systemInstruction:
          "You update four living markdown memory documents for Sama Mentor. Return strict JSON only.",
        messages: [{ role: "user", content: prompt }],
        schema: {
          type: "object",
          properties: {
            status: { type: "string" },
            updates: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  memory_type: {
                    type: "string",
                    enum: MEMORY_DOCUMENT_TYPES
                  },
                  should_update: { type: "boolean" },
                  updated_markdown: { type: "string" },
                  change_summary: { type: "string" },
                  confidence_score: { type: "number" }
                },
                required: [
                  "memory_type",
                  "should_update",
                  "updated_markdown",
                  "change_summary",
                  "confidence_score"
                ]
              }
            },
            global_summary: { type: "string" }
          },
          required: ["status", "updates", "global_summary"]
        },
        temperature: 0,
        maxOutputTokens: 3000,
        metadata: {
          component: "memory_document_update",
          conversation_id: input.conversationId,
          reasoning_effort: "low"
        }
      });
      const updates = normalizeMemoryDocumentUpdates(output.data.updates ?? []);
      const usefulUpdates = updates.filter((update) =>
        update.shouldUpdate && update.updatedMarkdown.trim().length > 100 && update.confidenceScore >= 0.45
      );
      const status = usefulUpdates.length > 0 ? "updated" : "no_change";
      const result: MemoryDocumentUpdateResult = {
        status,
        updates,
        globalSummary: normalizeSummary(output.data.global_summary),
        memoryTypesConsidered: considered,
        memoryTypesUpdated: usefulUpdates.map((update) => update.memoryType),
        updatedDocumentIds: [],
        versionIds: [],
        rawModelOutput: output.rawText
      };

      if (input.apply !== false) {
        for (const update of usefulUpdates) {
          const updated = await this.memoryDocumentService.updateMemoryDocument(
            update.memoryType,
            update.updatedMarkdown,
            update.changeSummary,
            input.conversationId,
            input.sourceMessageIds ?? [],
            ownerId
          );
          result.updatedDocumentIds.push(updated.document.id);
          result.versionIds.push(updated.versionId);
        }

        const log = await this.memoryDocumentService.createUpdateLog({
          conversationId: input.conversationId,
          status,
          memoryTypesConsidered: considered,
          memoryTypesUpdated: result.memoryTypesUpdated,
          updateSummary: result.globalSummary,
          rawModelOutput: output.rawText,
          metadataJson: {
            updated_document_ids: result.updatedDocumentIds,
            version_ids: result.versionIds
          }
        });
        result.logId = log.id;
      }

      return result;
    } catch (error) {
      const summary = summarizeMemoryDocumentUpdateError(error);
      const log = await this.memoryDocumentService.createUpdateLog({
        conversationId: input.conversationId,
        status: "failed_open",
        memoryTypesConsidered: considered,
        memoryTypesUpdated: [],
        updateSummary: "Memory document update failed open.",
        errorMessage: summary,
        rawModelOutput: error instanceof StructuredOutputParseError ? error.rawTextPreview : null,
        metadataJson: {
          error_name: error instanceof Error ? error.name : "UnknownError"
        }
      });

      return {
        status: "failed_open",
        updates: [],
        globalSummary: "Memory document update failed open.",
        memoryTypesConsidered: considered,
        memoryTypesUpdated: [],
        updatedDocumentIds: [],
        versionIds: [],
        logId: log.id,
        errorMessage: summary,
        rawModelOutput: error instanceof StructuredOutputParseError ? error.rawTextPreview : undefined
      };
    }
  }
}

export function normalizeMemoryDocumentUpdates(rawUpdates: RawMemoryDocumentUpdate[]): MemoryDocumentUpdate[] {
  if (!Array.isArray(rawUpdates)) {
    throw new ModelProviderError("Memory document update output must include updates array.");
  }

  return rawUpdates.map((raw) => {
    const memoryType = normalizeMemoryDocumentType(raw.memory_type);
    const shouldUpdate = typeof raw.should_update === "boolean" ? raw.should_update : Boolean(raw.should_update);
    const updatedMarkdown = sanitizeMemoryDocumentMarkdown(memoryType, normalizeOptionalString(raw.updated_markdown));
    const changeSummary = normalizeOptionalString(raw.change_summary) || `${memoryType}: no change`;
    const confidenceScore = normalizeConfidence(raw.confidence_score);

    return {
      memoryType,
      shouldUpdate,
      updatedMarkdown,
      changeSummary,
      confidenceScore
    };
  });
}

function normalizeMemoryDocumentType(value: unknown): MemoryDocumentType {
  const normalized = typeof value === "string" ? value.trim() : "";

  if (!MEMORY_DOCUMENT_TYPES.includes(normalized as MemoryDocumentType)) {
    throw new ModelProviderError(`Invalid memory document type "${normalized}".`);
  }

  return normalized as MemoryDocumentType;
}

function normalizeOptionalString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeConfidence(value: unknown): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    return 0;
  }

  return parsed;
}

function normalizeSummary(value: unknown): string {
  const normalized = normalizeOptionalString(value);
  return normalized || "No useful memory document changes.";
}

function summarizeMemoryDocumentUpdateError(error: unknown): string {
  if (error instanceof StructuredOutputParseError) {
    return `${error.name}: ${error.message}${error.rawTextPreview ? ` Raw preview: ${error.rawTextPreview}` : ""}`;
  }

  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }

  return String(error);
}

function buildDeterministicIdentityOnboardingUpdates(
  messages: ProcessMemoryDocumentUpdateInput["latestMessages"],
  currentDocuments: MemoryDocument[]
): MemoryDocumentUpdate[] {
  const latestUserMessage = [...messages].reverse().find((message) => message.role === "user" && message.content.trim());
  const text = latestUserMessage?.content.trim() ?? "";

  if (!text) {
    return [];
  }

  const founderName = extractFounderName(text);
  const cosmicQVision = extractCosmicQVision(text);
  const mentorHelp = /\b(mentor|help me|help us|execute like hell|world[-\s]?class product|build(?:ing)? cosmic q)\b/iu.test(text);
  const oneQuestionPreference = /\b(one question at a time|ask me one question|ask one question|slow down|one thing at a time)\b/iu.test(text);

  if (!founderName && !cosmicQVision && !mentorHelp && !oneQuestionPreference) {
    return [];
  }

  const updates: MemoryDocumentUpdate[] = [];
  const personalDocument = currentDocuments.find((document) => document.memoryType === "personal_persona");
  const cosmicQDocument = currentDocuments.find((document) => document.memoryType === "cosmicq_progress");
  const currentWorkingDocument = currentDocuments.find((document) => document.memoryType === "current_working");

  if (founderName && personalDocument) {
    const nextText = addUniqueBulletToSection(
      sanitizeMemoryDocumentMarkdown("personal_persona", personalDocument.mainText),
      "Nature and Temperament",
      `- User name: ${founderName}.`
    );

    if (nextText !== personalDocument.mainText) {
      updates.push({
        memoryType: "personal_persona",
        shouldUpdate: true,
        updatedMarkdown: nextText,
        changeSummary: `Stored explicit founder identity: ${founderName}.`,
        confidenceScore: 0.95
      });
    }
  }

  if (oneQuestionPreference && personalDocument) {
    const sanitizedPersonalText = sanitizeMemoryDocumentMarkdown("personal_persona", personalDocument.mainText);
    const nextText = addUniqueBulletToSection(
      sanitizedPersonalText,
      "Communication Preferences",
      "- Communication preference: ask one focused question at a time; do not force menus or one-word option choices."
    );

    if (nextText !== personalDocument.mainText) {
      updates.push({
        memoryType: "personal_persona",
        shouldUpdate: true,
        updatedMarkdown: nextText,
        changeSummary: "Stored explicit preference for one focused question at a time.",
        confidenceScore: 0.95
      });
    }
  }

  if (cosmicQVision && cosmicQDocument) {
    const nextText = addUniqueBulletToSection(
      cosmicQDocument.mainText,
      "Vision",
      `- Cosmic Q vision: ${cosmicQVision}.`
    );

    if (nextText !== cosmicQDocument.mainText) {
      updates.push({
        memoryType: "cosmicq_progress",
        shouldUpdate: true,
        updatedMarkdown: nextText,
        changeSummary: "Stored explicit Cosmic Q vision/context from the founder.",
        confidenceScore: 0.95
      });
    }
  }

  if ((founderName || cosmicQVision || mentorHelp || oneQuestionPreference) && currentWorkingDocument) {
    const sanitizedCurrentWorkingText = sanitizeMemoryDocumentMarkdown("current_working", currentWorkingDocument.mainText);
    const alreadyHasGroundedCosmicQContext = normalizeForDuplicateCheck(sanitizedCurrentWorkingText).includes("building cosmic q") &&
      normalizeForDuplicateCheck(sanitizedCurrentWorkingText).includes("sama mentor grounded");

    if (!founderName && !cosmicQVision && !oneQuestionPreference && alreadyHasGroundedCosmicQContext && sanitizedCurrentWorkingText === currentWorkingDocument.mainText) {
      return updates;
    }

    if (oneQuestionPreference) {
      const nextText = addUniqueBulletToSection(
        sanitizedCurrentWorkingText,
        "Recent Sama Advice",
        "- Maintain one-question-at-a-time flow; do not force option menus."
      );

      if (nextText !== currentWorkingDocument.mainText) {
        updates.push({
          memoryType: "current_working",
          shouldUpdate: true,
          updatedMarkdown: nextText,
          changeSummary: "Stored one-question-at-a-time working cadence and cleaned stale menus.",
          confidenceScore: 0.95
        });
      }

      return updates;
    }

    const contextParts = [
      founderName ? `${founderName} is building Cosmic Q` : "The founder is building Cosmic Q",
      cosmicQVision ? `with the stated vision: ${cosmicQVision}` : undefined,
      mentorHelp ? "and wants Sama Mentor grounded in that work" : "and wants future mentoring grounded in that context"
    ].filter(Boolean);
    const nextText = addUniqueBulletToSection(
      sanitizedCurrentWorkingText,
      "Current Priority",
      `- Active context: ${contextParts.join(" ")}.`
    );

    if (nextText !== currentWorkingDocument.mainText) {
      updates.push({
        memoryType: "current_working",
        shouldUpdate: true,
        updatedMarkdown: nextText,
        changeSummary: "Stored active Cosmic Q working context for future mentoring.",
        confidenceScore: 0.9
      });
    }
  }

  return updates;
}

export function sanitizeMemoryDocumentMarkdown(memoryType: MemoryDocumentType, markdown: string): string {
  if (memoryType !== "current_working" && memoryType !== "personal_persona") {
    return markdown;
  }

  return markdown
    .split(/\r?\n/u)
    .filter((line) => !isUnsafeCurrentWorkingLine(line))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trimEnd();
}

function isUnsafeCurrentWorkingLine(line: string): boolean {
  return [
    /\bpick one\b/iu,
    /\bone[-\s]?word\b/iu,
    /\banswer with one word\b/iu,
    /\boffer a few options\b/iu,
    /\bContent\s*\|\s*Assess\b/u,
    /\bTutorOps\b/u,
    /\bsegment fixed to Teachers\b/iu,
    /\bJTBD wedge\b/iu,
    /\b5-slide story\b/iu,
    /\bconstrained choices\b/iu,
    /\bproduct\/users\/fundraising\/hiring\b/iu
  ].some((pattern) => pattern.test(line));
}

function extractFounderName(text: string): string | undefined {
  const match = text.match(/\b(?:[iI]['’]?m|[iI] am|[Mm]y name is|[Tt]his is)\s+([A-Z][A-Za-z0-9_-]{1,40})\b/u);
  const name = match?.[1]?.trim();

  if (!name || /^(building|founder|working)$/iu.test(name)) {
    return undefined;
  }

  return name;
}

function extractCosmicQVision(text: string): string | undefined {
  const patterns = [
    /\bbuilding\s+cosmic\s*q\s+to\s+(?:build\s+)?(.+?)(?:[.!?]\s|[.!?]$|$)/iu
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    const vision = cleanupExtractedFact(match?.[1]);

    if (vision) {
      return vision;
    }
  }

  return undefined;
}

function cleanupExtractedFact(value: string | undefined): string | undefined {
  const cleaned = value
    ?.replace(/\s+/gu, " ")
    .replace(/\s+understood$/iu, "")
    .trim();

  return cleaned && cleaned.length > 2 ? cleaned : undefined;
}

function addUniqueBulletToSection(markdown: string, sectionTitle: string, bullet: string): string {
  if (normalizeForDuplicateCheck(markdown).includes(normalizeForDuplicateCheck(bullet))) {
    return markdown;
  }

  const lines = markdown.split("\n");
  const sectionIndex = lines.findIndex((line) =>
    line.trim().toLowerCase() === `## ${sectionTitle}`.toLowerCase()
  );

  if (sectionIndex === -1) {
    return `${markdown.trimEnd()}\n\n## ${sectionTitle}\n\n${bullet}\n`;
  }

  const insertIndex = sectionIndex + 1;
  const insertion = lines[insertIndex]?.trim() ? ["", bullet] : [bullet];
  lines.splice(insertIndex, 0, ...insertion);

  return lines.join("\n");
}

function normalizeForDuplicateCheck(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, " ").trim();
}
