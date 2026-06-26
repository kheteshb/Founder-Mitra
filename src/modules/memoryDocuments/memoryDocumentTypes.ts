import type {
  CreateMemoryDocumentInput,
  CreateMemoryDocumentVersionInput,
  CreateMemoryUpdateLogInput,
  MemoryDocument,
  MemoryDocumentType,
  MemoryDocumentVersion,
  MemoryUpdateLog
} from "../../db/repositories/memoryDocuments";
import type { Queryable } from "../../db/repositories/types";

export type {
  MemoryDocument,
  MemoryDocumentType,
  MemoryDocumentVersion,
  MemoryUpdateLog
};

export const MEMORY_DOCUMENT_TYPES: MemoryDocumentType[] = [
  "personal_persona",
  "founder_persona",
  "cosmicq_progress",
  "current_working"
];

export type MemoryDocumentUpdateStatus = "updated" | "no_change" | "failed_open";

export interface MemoryDocumentTemplate {
  memoryType: MemoryDocumentType;
  slug: string;
  title: string;
  mainText: string;
}

export interface MemoryDocumentRepository {
  createMemoryDocument(db: Queryable, input: CreateMemoryDocumentInput): Promise<MemoryDocument>;
  getMemoryDocumentBySlug(db: Queryable, slug: string): Promise<MemoryDocument | null>;
  getMemoryDocumentsByOwner(db: Queryable, ownerId?: string): Promise<MemoryDocument[]>;
  getActiveMemoryDocuments(db: Queryable, ownerId?: string): Promise<MemoryDocument[]>;
  getMemoryDocumentByType(db: Queryable, memoryType: MemoryDocumentType, ownerId?: string): Promise<MemoryDocument | null>;
  updateMemoryDocumentText(db: Queryable, id: string, input: { mainText: string; rawMetadataJson?: Record<string, unknown> }): Promise<MemoryDocument | null>;
  createMemoryDocumentVersion(db: Queryable, input: CreateMemoryDocumentVersionInput): Promise<MemoryDocumentVersion>;
  getLatestVersionNumber(db: Queryable, memoryDocumentId: string): Promise<number>;
  listMemoryDocumentVersions(db: Queryable, memoryDocumentId: string): Promise<MemoryDocumentVersion[]>;
  createMemoryUpdateLog(db: Queryable, input: CreateMemoryUpdateLogInput): Promise<MemoryUpdateLog>;
  listMemoryUpdateLogsForConversation(db: Queryable, conversationId: string): Promise<MemoryUpdateLog[]>;
}

export interface MemoryDocumentVerification {
  ownerId: string;
  documents: Array<{
    memoryType: MemoryDocumentType;
    slug: string;
    title: string;
    exists: boolean;
    textLength: number;
    versionCount: number;
    updatedAt?: string;
    missingSections: string[];
  }>;
  missingCount: number;
  ready: boolean;
}

export interface MemoryDocumentUpdateModelInputMessage {
  id?: string;
  role: string;
  content: string;
  created_at?: string | Date;
}

export interface RawMemoryDocumentUpdate {
  memory_type?: unknown;
  should_update?: unknown;
  updated_markdown?: unknown;
  change_summary?: unknown;
  confidence_score?: unknown;
}

export interface RawMemoryDocumentUpdateOutput {
  status?: unknown;
  updates?: RawMemoryDocumentUpdate[];
  global_summary?: unknown;
}

export interface MemoryDocumentUpdate {
  memoryType: MemoryDocumentType;
  shouldUpdate: boolean;
  updatedMarkdown: string;
  changeSummary: string;
  confidenceScore: number;
}

export interface MemoryDocumentUpdateResult {
  status: MemoryDocumentUpdateStatus;
  updates: MemoryDocumentUpdate[];
  globalSummary: string;
  memoryTypesConsidered: MemoryDocumentType[];
  memoryTypesUpdated: MemoryDocumentType[];
  updatedDocumentIds: string[];
  versionIds: string[];
  logId?: string;
  errorMessage?: string;
  rawModelOutput?: string;
}

export interface ProcessMemoryDocumentUpdateInput {
  conversationId?: string;
  latestMessages: MemoryDocumentUpdateModelInputMessage[];
  currentMemoryDocuments?: MemoryDocument[];
  ownerId?: string;
  sourceMessageIds?: string[];
  apply?: boolean;
}
