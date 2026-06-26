import type {
  CreateDocumentChunkInput,
  DocumentChunk
} from "../../db/repositories/documentChunks";
import type {
  CreateSourceDocumentInput,
  SourceDocument
} from "../../db/repositories/sourceDocuments";
import type { Source } from "../../db/repositories/sources";
import type { Queryable } from "../../db/repositories/types";
import type { ModelProvider } from "../models";

export const SOURCE_CONTENT_TYPES = ["transcript", "blog", "essay", "article", "notes", "other"] as const;

export type SourceContentType = typeof SOURCE_CONTENT_TYPES[number];

export interface ChunkSourceDocumentOptions {
  sourceId: string;
  contentType: SourceContentType;
  targetWords?: number;
  overlapWords?: number;
}

export interface PreparedDocumentChunk {
  chunkIndex: number;
  text: string;
  tokenCountEstimate: number;
  metadataJson: Record<string, unknown>;
}

export interface AddSourceDocumentInput {
  sourceId: string;
  filePath: string;
  contentType: SourceContentType;
  targetWords?: number;
  overlapWords?: number;
  embed?: boolean;
  dryRun?: boolean;
}

export interface SourceDocumentReport {
  sourceId: string;
  filePath: string;
  contentType: SourceContentType;
  rawCharacterCount: number;
  cleanedCharacterCount: number;
  chunkCount: number;
  targetWords: number;
  overlapWords: number;
  embedded: boolean;
  embeddingFailures: SourceDocumentEmbeddingFailure[];
  sourceDocumentId?: string;
}

export interface SourceDocumentEmbeddingFailure {
  chunkIndex: number;
  reason: string;
}

export interface AddSourceDocumentResult {
  document: SourceDocument | null;
  chunks: DocumentChunk[] | PreparedDocumentChunk[];
  report: SourceDocumentReport;
}

export interface SourceDocumentRepository {
  getSourceById(db: Queryable, id: string): Promise<Source | null>;
  createSourceDocument(db: Queryable, input: CreateSourceDocumentInput): Promise<SourceDocument>;
  getSourceDocumentById(db: Queryable, id: string): Promise<SourceDocument | null>;
  listSourceDocumentsBySourceId(db: Queryable, sourceId: string): Promise<SourceDocument[]>;
  bulkCreateDocumentChunks(db: Queryable, inputs: CreateDocumentChunkInput[]): Promise<DocumentChunk[]>;
  listChunksByDocumentId(db: Queryable, sourceDocumentId: string): Promise<DocumentChunk[]>;
  updateChunkEmbedding(
    db: Queryable,
    id: string,
    embeddingModel: string,
    embeddingJson: Record<string, unknown>
  ): Promise<DocumentChunk | null>;
}

export interface SourceDocumentServiceOptions {
  db?: Queryable;
  repository?: SourceDocumentRepository;
  modelProvider?: ModelProvider;
  readTextFile?: (filePath: string) => Promise<string>;
}
