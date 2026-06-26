import type { CreateSourceInput, Source, UpdateSourceInput } from "../../db/repositories/sources";
import type { JsonObject, Queryable } from "../../db/repositories/types";

export interface TextSourceSidecarMetadata {
  title?: string;
  url?: string | null;
  source_name?: string | null;
  author_or_host?: string | null;
  published_at?: string | null;
  topic_tags?: string[] | string | null;
  relevance_score?: number | string | null;
  transcript_url?: string | null;
  video_audio_url?: string | null;
}

export interface TextSourceImportRepository {
  getSourceByContentHash(db: Queryable, contentHash: string, personaId?: string): Promise<Source | null>;
  getSourceByPersonaTitleAndType(
    db: Queryable,
    input: { personaId: string; title: string; sourceType: string }
  ): Promise<Source | null>;
  getSourceByVideoId(db: Queryable, input: { personaId: string; videoId: string }): Promise<Source | null>;
  createSource(db: Queryable, input: CreateSourceInput): Promise<Source>;
  updateSource(db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null>;
}

export interface TextSourceImportOptions {
  folderPath: string;
  personaId?: string;
  sourceType?: string;
  primaryOrSecondary?: string;
  includeInCorpus?: string;
  dryRun?: boolean;
  updateExisting?: boolean;
  db?: Queryable;
  repository?: TextSourceImportRepository;
  importedAt?: Date;
}

export interface PreparedTextSourceFile {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  title: string;
  content: string;
  contentHash: string;
  videoId?: string;
  characterCount: number;
  sourceInput: CreateSourceInput;
  rawMetadataJson: JsonObject;
}

export interface InvalidTextSourceFile {
  filePath: string;
  fileName?: string;
  errors: string[];
}

export interface SkippedTextSourceDuplicate {
  filePath: string;
  title: string;
  contentHash: string;
  existingSourceId?: string;
  reason:
    | "duplicate_in_folder_content_hash"
    | "duplicate_in_folder_title"
    | "duplicate_in_folder_video_id"
    | "duplicate_in_database_content_hash"
    | "duplicate_in_database_title"
    | "duplicate_in_database_video_id";
}

export interface TextSourceImportVerification {
  totalSources: number;
  totalPersonaSources: number;
  sourceTypeCount: number;
  rowsWithMainText: number;
  rowsWithNullUrl: number;
  duplicateCountSkipped: number;
}

export interface TextSourceImportReport {
  folderPath: string;
  personaId: string;
  sourceType: string;
  dryRun: boolean;
  updateExisting: boolean;
  totalTxtFilesFound: number;
  validFiles: number;
  inserted: number;
  updated: number;
  updatedExistingIncomplete: number;
  skippedDuplicates: SkippedTextSourceDuplicate[];
  invalidFiles: InvalidTextSourceFile[];
  totalCharactersImported: number;
  averageCharactersPerSource: number;
  errors: string[];
  verification?: TextSourceImportVerification;
}
