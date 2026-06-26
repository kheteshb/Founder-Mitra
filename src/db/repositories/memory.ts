import { randomUUID } from "node:crypto";

import { buildUpdateSet, toNullableNumber, type JsonObject, type Queryable } from "./types";

export interface Memory {
  id: string;
  memoryType: string;
  title: string;
  content: string;
  importanceScore: number;
  confidenceScore: number | null;
  status: string;
  sourceConversationId: string | null;
  metadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMemoryInput {
  memoryType: string;
  title: string;
  content: string;
  importanceScore?: number;
  confidenceScore?: number | null;
  status?: string;
  sourceConversationId?: string | null;
  metadataJson?: JsonObject;
}

export type UpdateMemoryInput = Partial<CreateMemoryInput>;

interface MemoryRow {
  id: string;
  memory_type: string;
  title: string;
  content: string;
  importance_score: number;
  confidence_score: string | null;
  status: string;
  source_conversation_id: string | null;
  metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

const MEMORY_COLUMNS = `
  id,
  memory_type,
  title,
  content,
  importance_score,
  confidence_score,
  status,
  source_conversation_id,
  metadata_json,
  created_at,
  updated_at
`;

export async function createMemory(db: Queryable, input: CreateMemoryInput): Promise<Memory> {
  const result = await db.query<MemoryRow>(
    `
      insert into user_memory (
        id,
        memory_type,
        title,
        content,
        importance_score,
        confidence_score,
        status,
        source_conversation_id,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      returning ${MEMORY_COLUMNS}
    `,
    [
      randomUUID(),
      input.memoryType,
      input.title,
      input.content,
      input.importanceScore ?? 5,
      input.confidenceScore ?? null,
      input.status ?? "active",
      input.sourceConversationId ?? null,
      input.metadataJson ?? {}
    ]
  );

  return mapMemoryRow(result.rows[0]);
}

export async function getMemoryById(db: Queryable, id: string): Promise<Memory | null> {
  const result = await db.query<MemoryRow>(`select ${MEMORY_COLUMNS} from user_memory where id = $1`, [id]);
  return result.rows[0] ? mapMemoryRow(result.rows[0]) : null;
}

export async function listMemoryByType(db: Queryable, memoryType: string): Promise<Memory[]> {
  const result = await db.query<MemoryRow>(
    `select ${MEMORY_COLUMNS} from user_memory where memory_type = $1 order by importance_score desc, created_at desc`,
    [memoryType]
  );
  return result.rows.map(mapMemoryRow);
}

export async function listActiveMemory(db: Queryable): Promise<Memory[]> {
  const result = await db.query<MemoryRow>(
    `select ${MEMORY_COLUMNS} from user_memory where status = 'active' order by importance_score desc, created_at desc`
  );
  return result.rows.map(mapMemoryRow);
}

export async function updateMemory(db: Queryable, id: string, input: UpdateMemoryInput): Promise<Memory | null> {
  const values: unknown[] = [id];
  const setClauses = buildUpdateSet(input as Record<string, unknown>, [
    { key: "memoryType", column: "memory_type" },
    { key: "title", column: "title" },
    { key: "content", column: "content" },
    { key: "importanceScore", column: "importance_score" },
    { key: "confidenceScore", column: "confidence_score" },
    { key: "status", column: "status" },
    { key: "sourceConversationId", column: "source_conversation_id" },
    { key: "metadataJson", column: "metadata_json" }
  ], values);

  if (setClauses.length === 0) {
    return getMemoryById(db, id);
  }

  const result = await db.query<MemoryRow>(
    `update user_memory set ${setClauses.join(", ")} where id = $1 returning ${MEMORY_COLUMNS}`,
    values
  );

  return result.rows[0] ? mapMemoryRow(result.rows[0]) : null;
}

export async function markMemoryOutdated(db: Queryable, id: string): Promise<Memory | null> {
  return updateMemory(db, id, { status: "outdated" });
}

function mapMemoryRow(row: MemoryRow | undefined): Memory {
  if (!row) {
    throw new Error("Expected memory row.");
  }

  return {
    id: row.id,
    memoryType: row.memory_type,
    title: row.title,
    content: row.content,
    importanceScore: row.importance_score,
    confidenceScore: toNullableNumber(row.confidence_score),
    status: row.status,
    sourceConversationId: row.source_conversation_id,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
