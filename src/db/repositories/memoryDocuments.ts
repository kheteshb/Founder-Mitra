import { randomUUID } from "node:crypto";

import { buildUpdateSet, type JsonObject, type Queryable } from "./types";

export type MemoryDocumentType =
  | "personal_persona"
  | "founder_persona"
  | "cosmicq_progress"
  | "current_working";

export interface MemoryDocument {
  id: string;
  ownerId: string;
  memoryType: MemoryDocumentType;
  title: string;
  slug: string;
  mainText: string;
  status: string;
  rawMetadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMemoryDocumentInput {
  ownerId?: string;
  memoryType: MemoryDocumentType;
  title: string;
  slug: string;
  mainText: string;
  status?: string;
  rawMetadataJson?: JsonObject;
}

export interface UpdateMemoryDocumentTextInput {
  mainText: string;
  rawMetadataJson?: JsonObject;
}

export interface MemoryDocumentVersion {
  id: string;
  memoryDocumentId: string;
  versionNumber: number;
  mainText: string;
  changeSummary: string | null;
  sourceConversationId: string | null;
  sourceMessageIds: string[];
  createdAt: Date;
}

export interface CreateMemoryDocumentVersionInput {
  memoryDocumentId: string;
  versionNumber: number;
  mainText: string;
  changeSummary?: string | null;
  sourceConversationId?: string | null;
  sourceMessageIds?: string[];
}

export interface MemoryUpdateLog {
  id: string;
  conversationId: string | null;
  status: string;
  memoryTypesConsidered: string[];
  memoryTypesUpdated: string[];
  updateSummary: string | null;
  errorMessage: string | null;
  rawModelOutput: string | null;
  metadataJson: JsonObject;
  createdAt: Date;
}

export interface CreateMemoryUpdateLogInput {
  conversationId?: string | null;
  status: "updated" | "no_change" | "failed_open";
  memoryTypesConsidered?: string[];
  memoryTypesUpdated?: string[];
  updateSummary?: string | null;
  errorMessage?: string | null;
  rawModelOutput?: string | null;
  metadataJson?: JsonObject;
}

interface MemoryDocumentRow {
  id: string;
  owner_id: string;
  memory_type: MemoryDocumentType;
  title: string;
  slug: string;
  main_text: string;
  status: string;
  raw_metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

interface MemoryDocumentVersionRow {
  id: string;
  memory_document_id: string;
  version_number: number;
  main_text: string;
  change_summary: string | null;
  source_conversation_id: string | null;
  source_message_ids: string[];
  created_at: Date;
}

interface MemoryUpdateLogRow {
  id: string;
  conversation_id: string | null;
  status: string;
  memory_types_considered: string[];
  memory_types_updated: string[];
  update_summary: string | null;
  error_message: string | null;
  raw_model_output: string | null;
  metadata_json: JsonObject;
  created_at: Date;
}

const MEMORY_DOCUMENT_COLUMNS = `
  id,
  owner_id,
  memory_type,
  title,
  slug,
  main_text,
  status,
  raw_metadata_json,
  created_at,
  updated_at
`;

const MEMORY_DOCUMENT_VERSION_COLUMNS = `
  id,
  memory_document_id,
  version_number,
  main_text,
  change_summary,
  source_conversation_id,
  source_message_ids,
  created_at
`;

const MEMORY_UPDATE_LOG_COLUMNS = `
  id,
  conversation_id,
  status,
  memory_types_considered,
  memory_types_updated,
  update_summary,
  error_message,
  raw_model_output,
  metadata_json,
  created_at
`;

export async function createMemoryDocument(db: Queryable, input: CreateMemoryDocumentInput): Promise<MemoryDocument> {
  const result = await db.query<MemoryDocumentRow>(
    `
      insert into memory_documents (
        id,
        owner_id,
        memory_type,
        title,
        slug,
        main_text,
        status,
        raw_metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8)
      returning ${MEMORY_DOCUMENT_COLUMNS}
    `,
    [
      randomUUID(),
      input.ownerId ?? "cosmicq_founder",
      input.memoryType,
      input.title,
      input.slug,
      input.mainText,
      input.status ?? "active",
      input.rawMetadataJson ?? {}
    ]
  );

  return mapMemoryDocumentRow(result.rows[0]);
}

export async function getMemoryDocumentBySlug(db: Queryable, slug: string): Promise<MemoryDocument | null> {
  const result = await db.query<MemoryDocumentRow>(
    `select ${MEMORY_DOCUMENT_COLUMNS} from memory_documents where slug = $1`,
    [slug]
  );
  return result.rows[0] ? mapMemoryDocumentRow(result.rows[0]) : null;
}

export async function getMemoryDocumentsByOwner(db: Queryable, ownerId = "cosmicq_founder"): Promise<MemoryDocument[]> {
  const result = await db.query<MemoryDocumentRow>(
    `select ${MEMORY_DOCUMENT_COLUMNS}
     from memory_documents
     where owner_id = $1
     order by memory_type asc, slug asc`,
    [ownerId]
  );
  return result.rows.map(mapMemoryDocumentRow);
}

export async function getActiveMemoryDocuments(db: Queryable, ownerId = "cosmicq_founder"): Promise<MemoryDocument[]> {
  const result = await db.query<MemoryDocumentRow>(
    `select ${MEMORY_DOCUMENT_COLUMNS}
     from memory_documents
     where owner_id = $1 and status = 'active'
     order by memory_type asc, slug asc`,
    [ownerId]
  );
  return result.rows.map(mapMemoryDocumentRow);
}

export async function getMemoryDocumentByType(
  db: Queryable,
  memoryType: MemoryDocumentType,
  ownerId = "cosmicq_founder"
): Promise<MemoryDocument | null> {
  const result = await db.query<MemoryDocumentRow>(
    `select ${MEMORY_DOCUMENT_COLUMNS}
     from memory_documents
     where owner_id = $1 and memory_type = $2 and status = 'active'
     order by updated_at desc
     limit 1`,
    [ownerId, memoryType]
  );
  return result.rows[0] ? mapMemoryDocumentRow(result.rows[0]) : null;
}

export async function updateMemoryDocumentText(
  db: Queryable,
  id: string,
  input: UpdateMemoryDocumentTextInput
): Promise<MemoryDocument | null> {
  const values: unknown[] = [id];
  const setClauses = buildUpdateSet(input as unknown as Record<string, unknown>, [
    { key: "mainText", column: "main_text" },
    { key: "rawMetadataJson", column: "raw_metadata_json" }
  ], values);

  if (setClauses.length === 0) {
    const result = await db.query<MemoryDocumentRow>(
      `select ${MEMORY_DOCUMENT_COLUMNS} from memory_documents where id = $1`,
      [id]
    );
    return result.rows[0] ? mapMemoryDocumentRow(result.rows[0]) : null;
  }

  const result = await db.query<MemoryDocumentRow>(
    `update memory_documents set ${setClauses.join(", ")} where id = $1 returning ${MEMORY_DOCUMENT_COLUMNS}`,
    values
  );
  return result.rows[0] ? mapMemoryDocumentRow(result.rows[0]) : null;
}

export async function createMemoryDocumentVersion(
  db: Queryable,
  input: CreateMemoryDocumentVersionInput
): Promise<MemoryDocumentVersion> {
  const result = await db.query<MemoryDocumentVersionRow>(
    `
      insert into memory_document_versions (
        id,
        memory_document_id,
        version_number,
        main_text,
        change_summary,
        source_conversation_id,
        source_message_ids
      )
      values ($1, $2, $3, $4, $5, $6, $7)
      returning ${MEMORY_DOCUMENT_VERSION_COLUMNS}
    `,
    [
      randomUUID(),
      input.memoryDocumentId,
      input.versionNumber,
      input.mainText,
      input.changeSummary ?? null,
      input.sourceConversationId ?? null,
      input.sourceMessageIds ?? []
    ]
  );

  return mapMemoryDocumentVersionRow(result.rows[0]);
}

export async function getLatestVersionNumber(db: Queryable, memoryDocumentId: string): Promise<number> {
  const result = await db.query<{ version_number: number | null }>(
    `select max(version_number) as version_number from memory_document_versions where memory_document_id = $1`,
    [memoryDocumentId]
  );
  return result.rows[0]?.version_number ?? 0;
}

export async function listMemoryDocumentVersions(db: Queryable, memoryDocumentId: string): Promise<MemoryDocumentVersion[]> {
  const result = await db.query<MemoryDocumentVersionRow>(
    `select ${MEMORY_DOCUMENT_VERSION_COLUMNS}
     from memory_document_versions
     where memory_document_id = $1
     order by version_number asc`,
    [memoryDocumentId]
  );
  return result.rows.map(mapMemoryDocumentVersionRow);
}

export async function createMemoryUpdateLog(db: Queryable, input: CreateMemoryUpdateLogInput): Promise<MemoryUpdateLog> {
  const result = await db.query<MemoryUpdateLogRow>(
    `
      insert into memory_update_logs (
        id,
        conversation_id,
        status,
        memory_types_considered,
        memory_types_updated,
        update_summary,
        error_message,
        raw_model_output,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      returning ${MEMORY_UPDATE_LOG_COLUMNS}
    `,
    [
      randomUUID(),
      input.conversationId ?? null,
      input.status,
      input.memoryTypesConsidered ?? [],
      input.memoryTypesUpdated ?? [],
      input.updateSummary ?? null,
      input.errorMessage ?? null,
      input.rawModelOutput ?? null,
      input.metadataJson ?? {}
    ]
  );

  return mapMemoryUpdateLogRow(result.rows[0]);
}

export async function listMemoryUpdateLogsForConversation(db: Queryable, conversationId: string): Promise<MemoryUpdateLog[]> {
  const result = await db.query<MemoryUpdateLogRow>(
    `select ${MEMORY_UPDATE_LOG_COLUMNS}
     from memory_update_logs
     where conversation_id = $1
     order by created_at desc`,
    [conversationId]
  );
  return result.rows.map(mapMemoryUpdateLogRow);
}

function mapMemoryDocumentRow(row: MemoryDocumentRow | undefined): MemoryDocument {
  if (!row) {
    throw new Error("Expected memory document row.");
  }

  return {
    id: row.id,
    ownerId: row.owner_id,
    memoryType: row.memory_type,
    title: row.title,
    slug: row.slug,
    mainText: row.main_text,
    status: row.status,
    rawMetadataJson: row.raw_metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapMemoryDocumentVersionRow(row: MemoryDocumentVersionRow | undefined): MemoryDocumentVersion {
  if (!row) {
    throw new Error("Expected memory document version row.");
  }

  return {
    id: row.id,
    memoryDocumentId: row.memory_document_id,
    versionNumber: row.version_number,
    mainText: row.main_text,
    changeSummary: row.change_summary,
    sourceConversationId: row.source_conversation_id,
    sourceMessageIds: row.source_message_ids,
    createdAt: row.created_at
  };
}

function mapMemoryUpdateLogRow(row: MemoryUpdateLogRow | undefined): MemoryUpdateLog {
  if (!row) {
    throw new Error("Expected memory update log row.");
  }

  return {
    id: row.id,
    conversationId: row.conversation_id,
    status: row.status,
    memoryTypesConsidered: row.memory_types_considered,
    memoryTypesUpdated: row.memory_types_updated,
    updateSummary: row.update_summary,
    errorMessage: row.error_message,
    rawModelOutput: row.raw_model_output,
    metadataJson: row.metadata_json,
    createdAt: row.created_at
  };
}
