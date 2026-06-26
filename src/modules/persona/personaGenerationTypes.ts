import type { PersonaFile, CreatePersonaFileInput } from "../../db/repositories/personaFiles";
import type { PersonaSourceChunkRow } from "../../db/repositories/personaSourceChunks";
import type { Queryable } from "../../db/repositories/types";

export type PersonaCategorySlug =
  | "sama_foundational"
  | "sama_worldview"
  | "sama_startup_judgment"
  | "sama_founder_advice"
  | "sama_ambition"
  | "sama_team_talent"
  | "sama_product"
  | "sama_fundraising"
  | "sama_communication_style"
  | "sama_contradictions"
  | "sama_situation_responses";

export interface PersonaCategoryConfig {
  slug: PersonaCategorySlug;
  title: string;
  description: string;
  preferredTopicTags: string[];
  preferredSourceTypes: string[];
  isFoundational: boolean;
  promptFocus: string;
  maxChunks: number;
}

export interface SelectedPersonaChunk extends PersonaSourceChunkRow {
  selectionScore: number;
  matchedTopicTags: string[];
}

export interface PersonaSourceSelectorRepository {
  listChunksForPersonaCategory(
    db: Queryable,
    query: {
      preferredTopicTags: string[];
      preferredSourceTypes: string[];
      maxChunks: number;
    }
  ): Promise<PersonaSourceChunkRow[]>;
}

export interface PersonaFileRepository {
  getPersonaFileBySlug(db: Queryable, slug: string): Promise<PersonaFile | null>;
  createPersonaFile(db: Queryable, input: CreatePersonaFileInput): Promise<PersonaFile>;
  upsertPersonaFile(db: Queryable, input: CreatePersonaFileInput): Promise<PersonaFile>;
}

export interface GeneratePersonaFileOptions {
  dryRun?: boolean;
  maxChunks?: number;
  overwrite?: boolean;
}

export interface PersonaGenerationReport {
  category: PersonaCategorySlug;
  title: string;
  selectedChunkCount: number;
  selectedSourceCount: number;
  selectedSources: PersonaSourceSummary[];
  savedPersonaFileId?: string;
  dryRun: boolean;
  warnings: string[];
  modelUsed?: string;
  markdown?: string;
}

export interface PersonaSourceSummary {
  sourceId: string;
  title: string;
  url: string;
  chunkCount: number;
}
