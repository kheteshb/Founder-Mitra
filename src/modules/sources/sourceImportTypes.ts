import type { CreateSourceInput, Source, UpdateSourceInput } from "../../db/repositories/sources";
import type { Queryable } from "../../db/repositories/types";

export type SourceImportInputType = "json" | "csv";

export interface ParsedSourceImportRow {
  rowNumber: number;
  raw: unknown;
}

export interface ParsedSourceImportFile {
  filePath: string;
  inputType: SourceImportInputType;
  rows: ParsedSourceImportRow[];
}

export interface ValidSourceImportRow {
  rowNumber: number;
  raw: unknown;
  title: string;
  url: string;
  sourceInput: CreateSourceInput;
}

export interface InvalidSourceImportRow {
  rowNumber: number;
  raw: unknown;
  title?: string;
  url?: string;
  errors: string[];
}

export interface SourceImportValidationResult {
  validRows: ValidSourceImportRow[];
  invalidRows: InvalidSourceImportRow[];
}

export interface SkippedDuplicateSourceImportRow {
  rowNumber: number;
  title: string;
  url: string;
  existingSourceId?: string;
  reason: "duplicate_in_file" | "duplicate_in_database";
}

export interface SourceImportReport {
  filePath: string;
  inputType: SourceImportInputType;
  totalRows: number;
  validRows: number;
  inserted: number;
  updated: number;
  skippedDuplicates: SkippedDuplicateSourceImportRow[];
  invalidRows: InvalidSourceImportRow[];
  errors: string[];
}

export interface SourceImportOptions {
  filePath: string;
  db?: Queryable;
  dryRun?: boolean;
  updateExisting?: boolean;
  repository?: SourceImportRepository;
}

export interface SourceImportRepository {
  getSourceByUrl(db: Queryable, url: string): Promise<Source | null>;
  createSource(db: Queryable, input: CreateSourceInput): Promise<Source>;
  updateSource(db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null>;
}
