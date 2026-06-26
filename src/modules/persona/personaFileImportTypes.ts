import type { Queryable } from "../../db/repositories/types";

export interface PersonaMarkdownImportOptions {
  folderPath: string;
  personaId?: string;
  dryRun?: boolean;
  updateExisting?: boolean;
  db?: Queryable;
  importedAt?: Date;
}

export interface PreparedPersonaMarkdownFile {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  slug: string;
  title: string;
  category: PersonaMarkdownCategory;
  isFoundational: boolean;
  mainText: string;
  contentHash: string;
  characterCount: number;
  rawMetadataJson: Record<string, unknown>;
}

export type PersonaMarkdownCategory =
  | "foundational"
  | "worldview"
  | "startup_judgment"
  | "founder_advice"
  | "ambition"
  | "team_talent"
  | "product"
  | "fundraising"
  | "communication_style"
  | "contradictions"
  | "situation_responses"
  | "comprehensive_master"
  | "extra_notes"
  | "other";

export interface InvalidPersonaMarkdownFile {
  filePath: string;
  fileName?: string;
  errors: string[];
}

export interface SkippedPersonaMarkdownDuplicate {
  filePath: string;
  slug: string;
  title: string;
  existingPersonaFileId?: string;
  reason: "duplicate_slug" | "duplicate_content_hash";
}

export interface PersonaMarkdownImportReport {
  folderPath: string;
  personaId: string;
  dryRun: boolean;
  updateExisting: boolean;
  mdFilesFound: number;
  validFiles: number;
  inserted: number;
  updated: number;
  skippedDuplicates: SkippedPersonaMarkdownDuplicate[];
  invalidEmptyFiles: InvalidPersonaMarkdownFile[];
  errors: string[];
  totalCharactersImported: number;
  finalPersonaFileCount: number | null;
  importedTitles: Array<{
    title: string;
    category: PersonaMarkdownCategory;
    isFoundational: boolean;
    slug: string;
  }>;
}
