import { randomUUID } from "node:crypto";

import { type JsonObject, type Queryable } from "./types";

export interface SourceDocument {
  id: string;
  sourceId: string;
  contentType: string;
  rawText: string | null;
  cleanedText: string | null;
  status: string;
  metadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSourceDocumentInput {
  sourceId: string;
  contentType: string;
  rawText?: string | null;
  cleanedText?: string | null;
  status?: string;
  metadataJson?: JsonObject;
}

interface SourceDocumentRow {
  id: string;
  source_id: string;
  content_type: string;
  raw_text: string | null;
  cleaned_text: string | null;
  status: string;
  metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

const SOURCE_DOCUMENT_COLUMNS = `
  id,
  source_id,
  content_type,
  raw_text,
  cleaned_text,
  status,
  metadata_json,
  created_at,
  updated_at
`;

export async function createSourceDocument(
  db: Queryable,
  input: CreateSourceDocumentInput
): Promise<SourceDocument> {
  const result = await db.query<SourceDocumentRow>(
    `
      insert into source_documents (
        id,
        source_id,
        content_type,
        raw_text,
        cleaned_text,
        status,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7)
      returning ${SOURCE_DOCUMENT_COLUMNS}
    `,
    [
      randomUUID(),
      input.sourceId,
      input.contentType,
      input.rawText ?? null,
      input.cleanedText ?? null,
      input.status ?? "cleaned",
      input.metadataJson ?? {}
    ]
  );

  return mapSourceDocumentRow(result.rows[0]);
}

export async function getSourceDocumentById(db: Queryable, id: string): Promise<SourceDocument | null> {
  const result = await db.query<SourceDocumentRow>(
    `select ${SOURCE_DOCUMENT_COLUMNS} from source_documents where id = $1`,
    [id]
  );
  return result.rows[0] ? mapSourceDocumentRow(result.rows[0]) : null;
}

export async function listSourceDocumentsBySourceId(db: Queryable, sourceId: string): Promise<SourceDocument[]> {
  const result = await db.query<SourceDocumentRow>(
    `select ${SOURCE_DOCUMENT_COLUMNS} from source_documents where source_id = $1 order by created_at desc`,
    [sourceId]
  );
  return result.rows.map(mapSourceDocumentRow);
}

function mapSourceDocumentRow(row: SourceDocumentRow | undefined): SourceDocument {
  if (!row) {
    throw new Error("Expected source document row.");
  }

  return {
    id: row.id,
    sourceId: row.source_id,
    contentType: row.content_type,
    rawText: row.raw_text,
    cleanedText: row.cleaned_text,
    status: row.status,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
