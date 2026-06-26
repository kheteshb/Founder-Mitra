import type { Queryable } from "./repositories/types";

export interface SourceColumnInfo {
  columnName: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
  columnDefault: string | null;
}

export interface SourceIndexInfo {
  indexName: string;
  indexDefinition: string;
}

export const REQUIRED_SOURCE_COLUMNS = [
  "id",
  "persona_id",
  "title",
  "url",
  "source_name",
  "author_or_host",
  "published_at",
  "source_type",
  "primary_or_secondary",
  "transcript_available",
  "transcript_url",
  "video_audio_url",
  "approximate_length",
  "topic_tags",
  "relevance_score",
  "include_in_corpus",
  "inclusion_reason",
  "main_text",
  "raw_metadata_json",
  "created_at",
  "updated_at"
] as const;

export async function getCurrentDatabaseName(db: Queryable): Promise<string> {
  const result = await db.query<{ current_database: string }>("select current_database()");
  return result.rows[0]?.current_database ?? "unknown";
}

export async function sourcesTableExists(db: Queryable): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `
      select exists (
        select 1
        from information_schema.tables
        where table_schema = 'public'
          and table_name = 'sources'
      )
    `
  );

  return Boolean(result.rows[0]?.exists);
}

export async function getSourceColumns(db: Queryable): Promise<SourceColumnInfo[]> {
  const result = await db.query<{
    column_name: string;
    data_type: string;
    udt_name: string;
    is_nullable: "YES" | "NO";
    column_default: string | null;
  }>(
    `
      select column_name, data_type, udt_name, is_nullable, column_default
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'sources'
      order by ordinal_position
    `
  );

  return result.rows.map((row) => ({
    columnName: row.column_name,
    dataType: row.data_type,
    udtName: row.udt_name,
    isNullable: row.is_nullable === "YES",
    columnDefault: row.column_default
  }));
}

export async function getSourceIndexes(db: Queryable): Promise<SourceIndexInfo[]> {
  const result = await db.query<{ indexname: string; indexdef: string }>(
    `
      select indexname, indexdef
      from pg_indexes
      where schemaname = 'public'
        and tablename = 'sources'
      order by indexname
    `
  );

  return result.rows.map((row) => ({
    indexName: row.indexname,
    indexDefinition: row.indexdef
  }));
}

export function getMissingSourceColumns(columns: SourceColumnInfo[]): string[] {
  const existing = new Set(columns.map((column) => column.columnName));
  return REQUIRED_SOURCE_COLUMNS.filter((column) => !existing.has(column));
}

export function formatSourceColumns(columns: SourceColumnInfo[]): string[] {
  return columns.map((column) => [
    column.columnName,
    `${column.dataType}${column.udtName !== column.dataType ? `/${column.udtName}` : ""}`,
    column.isNullable ? "nullable" : "not null",
    column.columnDefault ? `default ${column.columnDefault}` : "no default"
  ].join(" | "));
}
