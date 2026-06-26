import { randomUUID } from "node:crypto";

import { type JsonObject, type Queryable } from "./types";

export interface DocumentChunk {
  id: string;
  sourceDocumentId: string;
  chunkIndex: number;
  text: string;
  tokenCountEstimate: number | null;
  embeddingModel: string | null;
  embeddingJson: JsonObject | null;
  metadataJson: JsonObject;
  createdAt: Date;
}

export interface CreateDocumentChunkInput {
  sourceDocumentId: string;
  chunkIndex: number;
  text: string;
  tokenCountEstimate?: number | null;
  embeddingModel?: string | null;
  embeddingJson?: JsonObject | null;
  metadataJson?: JsonObject;
}

interface DocumentChunkRow {
  id: string;
  source_document_id: string;
  chunk_index: number;
  text: string;
  token_count_estimate: number | null;
  embedding_model: string | null;
  embedding_json: JsonObject | null;
  metadata_json: JsonObject;
  created_at: Date;
}

const DOCUMENT_CHUNK_COLUMNS = `
  id,
  source_document_id,
  chunk_index,
  text,
  token_count_estimate,
  embedding_model,
  embedding_json,
  metadata_json,
  created_at
`;

export async function createDocumentChunk(
  db: Queryable,
  input: CreateDocumentChunkInput
): Promise<DocumentChunk> {
  const result = await db.query<DocumentChunkRow>(
    `
      insert into document_chunks (
        id,
        source_document_id,
        chunk_index,
        text,
        token_count_estimate,
        embedding_model,
        embedding_json,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8)
      returning ${DOCUMENT_CHUNK_COLUMNS}
    `,
    [
      randomUUID(),
      input.sourceDocumentId,
      input.chunkIndex,
      input.text,
      input.tokenCountEstimate ?? null,
      input.embeddingModel ?? null,
      input.embeddingJson ?? null,
      input.metadataJson ?? {}
    ]
  );

  return mapDocumentChunkRow(result.rows[0]);
}

export async function bulkCreateDocumentChunks(
  db: Queryable,
  inputs: CreateDocumentChunkInput[]
): Promise<DocumentChunk[]> {
  const chunks: DocumentChunk[] = [];

  for (const input of inputs) {
    chunks.push(await createDocumentChunk(db, input));
  }

  return chunks;
}

export async function listChunksByDocumentId(db: Queryable, sourceDocumentId: string): Promise<DocumentChunk[]> {
  const result = await db.query<DocumentChunkRow>(
    `select ${DOCUMENT_CHUNK_COLUMNS} from document_chunks where source_document_id = $1 order by chunk_index asc`,
    [sourceDocumentId]
  );
  return result.rows.map(mapDocumentChunkRow);
}

export async function updateChunkEmbedding(
  db: Queryable,
  id: string,
  embeddingModel: string,
  embeddingJson: JsonObject
): Promise<DocumentChunk | null> {
  const result = await db.query<DocumentChunkRow>(
    `
      update document_chunks
      set embedding_model = $2,
          embedding_json = $3
      where id = $1
      returning ${DOCUMENT_CHUNK_COLUMNS}
    `,
    [id, embeddingModel, embeddingJson]
  );

  return result.rows[0] ? mapDocumentChunkRow(result.rows[0]) : null;
}

function mapDocumentChunkRow(row: DocumentChunkRow | undefined): DocumentChunk {
  if (!row) {
    throw new Error("Expected document chunk row.");
  }

  return {
    id: row.id,
    sourceDocumentId: row.source_document_id,
    chunkIndex: row.chunk_index,
    text: row.text,
    tokenCountEstimate: row.token_count_estimate,
    embeddingModel: row.embedding_model,
    embeddingJson: row.embedding_json,
    metadataJson: row.metadata_json,
    createdAt: row.created_at
  };
}
