import {
  createMemoryDocument,
  createMemoryDocumentVersion,
  createMemoryUpdateLog,
  getActiveMemoryDocuments,
  getLatestVersionNumber,
  getMemoryDocumentBySlug,
  getMemoryDocumentByType,
  getMemoryDocumentsByOwner,
  listMemoryDocumentVersions,
  listMemoryUpdateLogsForConversation,
  updateMemoryDocumentText
} from "../../db/repositories/memoryDocuments";
import type { CreateMemoryUpdateLogInput } from "../../db/repositories/memoryDocuments";
import type { Queryable } from "../../db/repositories/types";
import {
  DEFAULT_MEMORY_DOCUMENTS,
  DEFAULT_MEMORY_OWNER_ID,
  getRequiredSectionHeadings
} from "./memoryDocumentTemplates";
import type {
  MemoryDocument,
  MemoryDocumentRepository,
  MemoryDocumentType,
  MemoryDocumentVerification
} from "./memoryDocumentTypes";

export const defaultMemoryDocumentRepository: MemoryDocumentRepository = {
  createMemoryDocument,
  getMemoryDocumentBySlug,
  getMemoryDocumentsByOwner,
  getActiveMemoryDocuments,
  getMemoryDocumentByType,
  updateMemoryDocumentText,
  createMemoryDocumentVersion,
  getLatestVersionNumber,
  listMemoryDocumentVersions,
  createMemoryUpdateLog,
  listMemoryUpdateLogsForConversation
};

export interface MemoryDocumentServiceOptions {
  db: Queryable;
  repository?: MemoryDocumentRepository;
}

export class MemoryDocumentService {
  private readonly db: Queryable;

  private readonly repository: MemoryDocumentRepository;

  public constructor(options: MemoryDocumentServiceOptions) {
    this.db = options.db;
    this.repository = options.repository ?? defaultMemoryDocumentRepository;
  }

  public async initDefaultMemoryDocuments(ownerId = DEFAULT_MEMORY_OWNER_ID): Promise<MemoryDocument[]> {
    const documents: MemoryDocument[] = [];

    for (const template of DEFAULT_MEMORY_DOCUMENTS) {
      const existing = await this.repository.getMemoryDocumentBySlug(this.db, template.slug);

      if (existing) {
        documents.push(existing);
        continue;
      }

      const created = await this.repository.createMemoryDocument(this.db, {
        ownerId,
        memoryType: template.memoryType,
        slug: template.slug,
        title: template.title,
        mainText: template.mainText,
        rawMetadataJson: {
          initialized_from: "default_memory_document_template"
        }
      });
      await this.repository.createMemoryDocumentVersion(this.db, {
        memoryDocumentId: created.id,
        versionNumber: 1,
        mainText: created.mainText,
        changeSummary: "Initial default memory document template."
      });
      documents.push(created);
    }

    return documents;
  }

  public async getAllActiveMemoryDocuments(ownerId = DEFAULT_MEMORY_OWNER_ID): Promise<MemoryDocument[]> {
    return this.repository.getActiveMemoryDocuments(this.db, ownerId);
  }

  public async getMemoryDocumentForContext(memoryType: MemoryDocumentType, ownerId = DEFAULT_MEMORY_OWNER_ID): Promise<MemoryDocument | null> {
    return this.repository.getMemoryDocumentByType(this.db, memoryType, ownerId);
  }

  public async updateMemoryDocument(
    memoryType: MemoryDocumentType,
    newText: string,
    changeSummary?: string,
    sourceConversationId?: string,
    sourceMessageIds: string[] = [],
    ownerId = DEFAULT_MEMORY_OWNER_ID
  ): Promise<{ document: MemoryDocument; versionNumber: number; versionId: string }> {
    const existing = await this.repository.getMemoryDocumentByType(this.db, memoryType, ownerId);

    if (!existing) {
      throw new Error(`Memory document "${memoryType}" does not exist. Run npm run memory-docs:init first.`);
    }

    const updated = await this.repository.updateMemoryDocumentText(this.db, existing.id, {
      mainText: newText,
      rawMetadataJson: {
        ...existing.rawMetadataJson,
        last_change_summary: changeSummary,
        last_source_conversation_id: sourceConversationId,
        last_source_message_ids: sourceMessageIds
      }
    });

    if (!updated) {
      throw new Error(`Failed to update memory document "${memoryType}".`);
    }

    const versionNumber = (await this.repository.getLatestVersionNumber(this.db, existing.id)) + 1;
    const version = await this.repository.createMemoryDocumentVersion(this.db, {
      memoryDocumentId: existing.id,
      versionNumber,
      mainText: updated.mainText,
      changeSummary: changeSummary ?? null,
      sourceConversationId: sourceConversationId ?? null,
      sourceMessageIds
    });

    return {
      document: updated,
      versionNumber,
      versionId: version.id
    };
  }

  public async createUpdateLog(input: CreateMemoryUpdateLogInput) {
    return this.repository.createMemoryUpdateLog(this.db, input);
  }

  public async listUpdateLogsForConversation(conversationId: string) {
    return this.repository.listMemoryUpdateLogsForConversation(this.db, conversationId);
  }

  public async listVersions(memoryDocumentId: string) {
    return this.repository.listMemoryDocumentVersions(this.db, memoryDocumentId);
  }

  public async verifyMemoryDocuments(ownerId = DEFAULT_MEMORY_OWNER_ID): Promise<MemoryDocumentVerification> {
    const docs = await this.repository.getMemoryDocumentsByOwner(this.db, ownerId);
    const rows = await Promise.all(DEFAULT_MEMORY_DOCUMENTS.map(async (template) => {
      const document = docs.find((candidate) => candidate.slug === template.slug);
      const versions = document ? await this.repository.listMemoryDocumentVersions(this.db, document.id) : [];
      const missingSections = document
        ? getRequiredSectionHeadings(template.memoryType).filter((heading) => !document.mainText.includes(heading))
        : getRequiredSectionHeadings(template.memoryType);

      return {
        memoryType: template.memoryType,
        slug: template.slug,
        title: template.title,
        exists: Boolean(document),
        textLength: document?.mainText.length ?? 0,
        versionCount: versions.length,
        updatedAt: document?.updatedAt.toISOString(),
        missingSections
      };
    }));

    return {
      ownerId,
      documents: rows,
      missingCount: rows.filter((row) => !row.exists).length,
      ready: rows.every((row) => row.exists && row.textLength > 100 && row.missingSections.length === 0)
    };
  }
}
