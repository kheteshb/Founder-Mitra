import { randomUUID } from "node:crypto";

import { buildUpdateSet, toNullableNumber, type JsonObject, type Queryable } from "./types";

export interface PersonaFile {
  id: string;
  personaId: string;
  slug: string;
  title: string;
  category: string;
  mainText: string;
  contentMarkdown: string;
  isFoundational: boolean;
  sourceType: string;
  confidenceScore: number | null;
  sourceIds: string[];
  rawMetadataJson: JsonObject;
  metadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatePersonaFileInput {
  personaId?: string;
  slug: string;
  title: string;
  category: string;
  mainText?: string;
  contentMarkdown: string;
  isFoundational?: boolean;
  sourceType?: string;
  confidenceScore?: number | null;
  sourceIds?: string[];
  rawMetadataJson?: JsonObject;
  metadataJson?: JsonObject;
}

export type UpdatePersonaFileInput = Partial<CreatePersonaFileInput>;

interface PersonaFileRow {
  id: string;
  persona_id: string;
  slug: string;
  title: string;
  category: string;
  main_text: string;
  content_markdown: string;
  is_foundational: boolean;
  source_type: string;
  confidence_score: string | null;
  source_ids: string[];
  raw_metadata_json: JsonObject;
  metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

const PERSONA_FILE_COLUMNS = `
  id,
  persona_id,
  slug,
  title,
  category,
  main_text,
  content_markdown,
  is_foundational,
  source_type,
  confidence_score,
  source_ids,
  raw_metadata_json,
  metadata_json,
  created_at,
  updated_at
`;

export async function createPersonaFile(db: Queryable, input: CreatePersonaFileInput): Promise<PersonaFile> {
  const result = await db.query<PersonaFileRow>(
    `
      insert into persona_files (
        id,
        persona_id,
        slug,
        title,
        category,
        main_text,
        content_markdown,
        is_foundational,
        source_type,
        confidence_score,
        source_ids,
        raw_metadata_json,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      returning ${PERSONA_FILE_COLUMNS}
    `,
    [
      randomUUID(),
      input.personaId ?? "sama",
      input.slug,
      input.title,
      input.category,
      input.mainText ?? input.contentMarkdown,
      input.contentMarkdown,
      input.isFoundational ?? false,
      input.sourceType ?? "generated_persona_md",
      input.confidenceScore ?? null,
      input.sourceIds ?? [],
      input.rawMetadataJson ?? input.metadataJson ?? {},
      input.metadataJson ?? {}
    ]
  );

  return mapPersonaFileRow(result.rows[0]);
}

export async function getPersonaFileBySlug(db: Queryable, slug: string, personaId = "sama"): Promise<PersonaFile | null> {
  const result = await db.query<PersonaFileRow>(
    `select ${PERSONA_FILE_COLUMNS} from persona_files where slug = $1 and persona_id = $2`,
    [slug, personaId]
  );
  return result.rows[0] ? mapPersonaFileRow(result.rows[0]) : null;
}

export async function getPersonaFileByCategory(db: Queryable, category: string, personaId = "sama"): Promise<PersonaFile | null> {
  const result = await db.query<PersonaFileRow>(
    `select ${PERSONA_FILE_COLUMNS} from persona_files where category = $1 and persona_id = $2 order by updated_at desc limit 1`,
    [category, personaId]
  );
  return result.rows[0] ? mapPersonaFileRow(result.rows[0]) : null;
}

export async function listPersonaFiles(db: Queryable): Promise<PersonaFile[]> {
  const result = await db.query<PersonaFileRow>(
    `select ${PERSONA_FILE_COLUMNS} from persona_files order by category asc, slug asc`
  );
  return result.rows.map(mapPersonaFileRow);
}

export async function listPersonaFilesByCategory(db: Queryable, category: string, personaId = "sama"): Promise<PersonaFile[]> {
  const result = await db.query<PersonaFileRow>(
    `select ${PERSONA_FILE_COLUMNS}
     from persona_files
     where category = $1 and persona_id = $2
     order by is_foundational desc, slug asc`,
    [category, personaId]
  );
  return result.rows.map(mapPersonaFileRow);
}

export async function listFoundationalPersonaFiles(db: Queryable, personaId = "sama"): Promise<PersonaFile[]> {
  const result = await db.query<PersonaFileRow>(
    `select ${PERSONA_FILE_COLUMNS}
     from persona_files
     where persona_id = $1 and is_foundational = true
     order by slug asc`,
    [personaId]
  );
  return result.rows.map(mapPersonaFileRow);
}

export async function updatePersonaFile(
  db: Queryable,
  slug: string,
  input: UpdatePersonaFileInput
): Promise<PersonaFile | null> {
  const values: unknown[] = [slug];
  const normalizedInput: UpdatePersonaFileInput = {
    ...input,
    mainText: input.mainText ?? input.contentMarkdown
  };
  const setClauses = buildUpdateSet(normalizedInput as Record<string, unknown>, [
    { key: "personaId", column: "persona_id" },
    { key: "slug", column: "slug" },
    { key: "title", column: "title" },
    { key: "category", column: "category" },
    { key: "mainText", column: "main_text" },
    { key: "contentMarkdown", column: "content_markdown" },
    { key: "isFoundational", column: "is_foundational" },
    { key: "sourceType", column: "source_type" },
    { key: "confidenceScore", column: "confidence_score" },
    { key: "sourceIds", column: "source_ids" },
    { key: "rawMetadataJson", column: "raw_metadata_json" },
    { key: "metadataJson", column: "metadata_json" }
  ], values);

  if (setClauses.length === 0) {
    return getPersonaFileBySlug(db, slug);
  }

  const result = await db.query<PersonaFileRow>(
    `update persona_files set ${setClauses.join(", ")} where slug = $1 returning ${PERSONA_FILE_COLUMNS}`,
    values
  );

  return result.rows[0] ? mapPersonaFileRow(result.rows[0]) : null;
}

export async function upsertPersonaFile(db: Queryable, input: CreatePersonaFileInput): Promise<PersonaFile> {
  const result = await db.query<PersonaFileRow>(
    `
      insert into persona_files (
        id,
        persona_id,
        slug,
        title,
        category,
        main_text,
        content_markdown,
        is_foundational,
        source_type,
        confidence_score,
        source_ids,
        raw_metadata_json,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      on conflict (slug) do update set
        persona_id = excluded.persona_id,
        title = excluded.title,
        category = excluded.category,
        main_text = excluded.main_text,
        content_markdown = excluded.content_markdown,
        is_foundational = excluded.is_foundational,
        source_type = excluded.source_type,
        confidence_score = excluded.confidence_score,
        source_ids = excluded.source_ids,
        raw_metadata_json = excluded.raw_metadata_json,
        metadata_json = excluded.metadata_json,
        updated_at = now()
      returning ${PERSONA_FILE_COLUMNS}
    `,
    [
      randomUUID(),
      input.personaId ?? "sama",
      input.slug,
      input.title,
      input.category,
      input.mainText ?? input.contentMarkdown,
      input.contentMarkdown,
      input.isFoundational ?? false,
      input.sourceType ?? "generated_persona_md",
      input.confidenceScore ?? null,
      input.sourceIds ?? [],
      input.rawMetadataJson ?? input.metadataJson ?? {},
      input.metadataJson ?? {}
    ]
  );

  return mapPersonaFileRow(result.rows[0]);
}

function mapPersonaFileRow(row: PersonaFileRow | undefined): PersonaFile {
  if (!row) {
    throw new Error("Expected persona file row.");
  }

  return {
    id: row.id,
    personaId: row.persona_id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    mainText: row.main_text,
    contentMarkdown: row.content_markdown,
    isFoundational: row.is_foundational,
    sourceType: row.source_type,
    confidenceScore: toNullableNumber(row.confidence_score),
    sourceIds: row.source_ids,
    rawMetadataJson: row.raw_metadata_json,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
