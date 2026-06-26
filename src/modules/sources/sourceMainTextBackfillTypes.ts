import type { Source, UpdateSourceInput } from "../../db/repositories/sources";
import type { Queryable } from "../../db/repositories/types";

export interface SourceMainTextBackfillRepository {
  listLocalTextSources(db: Queryable): Promise<Source[]>;
  updateSource(db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null>;
}

export interface SourceMainTextBackfillOptions {
  folderPath: string;
  dryRun?: boolean;
  db?: Queryable;
  repository?: SourceMainTextBackfillRepository;
}

export interface SourceMainTextBackfillUpdate {
  id: string;
  title: string;
  filePath: string;
  oldMainTextLength: number;
  newMainTextLength: number;
  dryRun: boolean;
}

export interface SourceMainTextBackfillMissingFile {
  id: string;
  title: string;
  originalFilePath: string | null;
  reason: string;
}

export interface SourceMainTextBackfillReport {
  folderPath: string;
  dryRun: boolean;
  totalLocalTxtSources: number;
  txtFilesFoundInFolder: number;
  filesFound: number;
  filesMissing: number;
  rowsNeedingUpdate: number;
  rowsAlreadyCorrect: number;
  rowsUpdated: number;
  rowsSkipped: number;
  errors: string[];
  updatedRows: SourceMainTextBackfillUpdate[];
  missingFiles: SourceMainTextBackfillMissingFile[];
}
