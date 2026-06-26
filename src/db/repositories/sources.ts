import { randomUUID } from "node:crypto";

import { buildUpdateSet, type JsonObject, type Queryable } from "./types";

export interface Source {
  id: string;
  personaId: string;
  title: string;
  url: string | null;
  sourceName: string | null;
  authorOrHost: string | null;
  publishedAt: Date | null;
  sourceType: string | null;
  primaryOrSecondary: string | null;
  transcriptAvailable: boolean;
  transcriptUrl: string | null;
  videoAudioUrl: string | null;
  approximateLength: string | null;
  topicTags: string[];
  relevanceScore: number | null;
  includeInCorpus: string;
  inclusionReason: string | null;
  mainText: string | null;
  rawMetadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSourceInput {
  title: string;
  personaId?: string;
  url?: string | null;
  sourceName?: string | null;
  authorOrHost?: string | null;
  publishedAt?: Date | string | null;
  sourceType?: string | null;
  primaryOrSecondary?: string | null;
  transcriptAvailable?: boolean;
  transcriptUrl?: string | null;
  videoAudioUrl?: string | null;
  approximateLength?: string | null;
  topicTags?: string[];
  relevanceScore?: number | null;
  includeInCorpus?: string;
  inclusionReason?: string | null;
  mainText?: string | null;
  rawMetadataJson?: JsonObject;
}

export type UpdateSourceInput = Partial<CreateSourceInput>;

export interface ListSourcesFilters {
  personaId?: string;
  sourceType?: string;
  primaryOrSecondary?: string;
  includeInCorpus?: string;
  q?: string;
}

interface SourceRow {
  id: string;
  persona_id: string;
  title: string;
  url: string | null;
  source_name: string | null;
  author_or_host: string | null;
  published_at: Date | null;
  source_type: string | null;
  primary_or_secondary: string | null;
  transcript_available: boolean;
  transcript_url: string | null;
  video_audio_url: string | null;
  approximate_length: string | null;
  topic_tags: string[];
  relevance_score: number | null;
  include_in_corpus: string;
  inclusion_reason: string | null;
  main_text: string | null;
  raw_metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

const SOURCE_COLUMNS = `
  id,
  persona_id,
  title,
  url,
  source_name,
  author_or_host,
  published_at,
  source_type,
  primary_or_secondary,
  transcript_available,
  transcript_url,
  video_audio_url,
  approximate_length,
  topic_tags,
  relevance_score,
  include_in_corpus,
  inclusion_reason,
  main_text,
  raw_metadata_json,
  created_at,
  updated_at
`;

export async function createSource(db: Queryable, input: CreateSourceInput): Promise<Source> {
  const result = await db.query<SourceRow>(
    `
      insert into sources (
        id,
        persona_id,
        title,
        url,
        source_name,
        author_or_host,
        published_at,
        source_type,
        primary_or_secondary,
        transcript_available,
        transcript_url,
        video_audio_url,
        approximate_length,
        topic_tags,
        relevance_score,
        include_in_corpus,
        inclusion_reason,
        main_text,
        raw_metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      returning ${SOURCE_COLUMNS}
    `,
    [
      randomUUID(),
      input.personaId ?? "sama",
      input.title,
      input.url ?? null,
      input.sourceName ?? null,
      input.authorOrHost ?? null,
      input.publishedAt ?? null,
      input.sourceType ?? null,
      input.primaryOrSecondary ?? null,
      input.transcriptAvailable ?? false,
      input.transcriptUrl ?? null,
      input.videoAudioUrl ?? null,
      input.approximateLength ?? null,
      input.topicTags ?? [],
      input.relevanceScore ?? null,
      input.includeInCorpus ?? "maybe",
      input.inclusionReason ?? null,
      input.mainText ?? null,
      input.rawMetadataJson ?? {}
    ]
  );

  return mapSourceRow(result.rows[0]);
}

export async function getSourceById(db: Queryable, id: string): Promise<Source | null> {
  const result = await db.query<SourceRow>(`select ${SOURCE_COLUMNS} from sources where id = $1`, [id]);
  return result.rows[0] ? mapSourceRow(result.rows[0]) : null;
}

export async function getSourceByUrl(db: Queryable, url: string): Promise<Source | null> {
  if (!url.trim()) {
    return null;
  }

  const result = await db.query<SourceRow>(`select ${SOURCE_COLUMNS} from sources where url = $1`, [url]);
  return result.rows[0] ? mapSourceRow(result.rows[0]) : null;
}

export async function getSourceByContentHash(
  db: Queryable,
  contentHash: string,
  personaId?: string
): Promise<Source | null> {
  if (!contentHash.trim()) {
    return null;
  }

  const values: unknown[] = [contentHash];
  const personaSql = personaId ? `and persona_id = $2` : "";

  if (personaId) {
    values.push(personaId);
  }

  const result = await db.query<SourceRow>(
    `
      select ${SOURCE_COLUMNS}
      from sources
      where raw_metadata_json ->> 'content_hash' = $1
      ${personaSql}
      order by created_at desc
      limit 1
    `,
    values
  );
  return result.rows[0] ? mapSourceRow(result.rows[0]) : null;
}

export async function getSourceByPersonaTitleAndType(
  db: Queryable,
  input: { personaId: string; title: string; sourceType: string }
): Promise<Source | null> {
  const result = await db.query<SourceRow>(
    `
      select ${SOURCE_COLUMNS}
      from sources
      where persona_id = $1
        and lower(title) = lower($2)
        and coalesce(source_type, '') = $3
      order by created_at desc
      limit 1
    `,
    [input.personaId, input.title, input.sourceType]
  );
  return result.rows[0] ? mapSourceRow(result.rows[0]) : null;
}

export async function getSourceByVideoId(
  db: Queryable,
  input: { personaId: string; videoId: string }
): Promise<Source | null> {
  if (!input.videoId.trim()) {
    return null;
  }

  const result = await db.query<SourceRow>(
    `
      select ${SOURCE_COLUMNS}
      from sources
      where persona_id = $1
        and raw_metadata_json ->> 'video_id' = $2
      order by created_at desc
      limit 1
    `,
    [input.personaId, input.videoId]
  );
  return result.rows[0] ? mapSourceRow(result.rows[0]) : null;
}

export async function sourceExistsByUrl(db: Queryable, url: string): Promise<boolean> {
  if (!url.trim()) {
    return false;
  }

  const result = await db.query<{ exists: boolean }>(
    `select exists(select 1 from sources where url = $1)`,
    [url]
  );
  return Boolean(result.rows[0]?.exists);
}

export async function listSources(db: Queryable, filters: ListSourcesFilters = {}): Promise<Source[]> {
  const values: unknown[] = [];
  const whereClauses: string[] = [];

  if (filters.personaId) {
    values.push(filters.personaId);
    whereClauses.push(`persona_id = $${values.length}`);
  }

  if (filters.sourceType) {
    values.push(filters.sourceType);
    whereClauses.push(`source_type = $${values.length}`);
  }

  if (filters.primaryOrSecondary) {
    values.push(filters.primaryOrSecondary);
    whereClauses.push(`primary_or_secondary = $${values.length}`);
  }

  if (filters.includeInCorpus) {
    values.push(filters.includeInCorpus);
    whereClauses.push(`include_in_corpus = $${values.length}`);
  }

  if (filters.q?.trim()) {
    values.push(`%${filters.q.trim()}%`);
    whereClauses.push(`(
      title ilike $${values.length}
      or coalesce(url, '') ilike $${values.length}
      or coalesce(source_name, '') ilike $${values.length}
      or coalesce(source_type, '') ilike $${values.length}
      or array_to_string(topic_tags, ' ') ilike $${values.length}
    )`);
  }

  const whereSql = whereClauses.length > 0 ? `where ${whereClauses.join(" and ")}` : "";
  const result = await db.query<SourceRow>(
    `select ${SOURCE_COLUMNS} from sources ${whereSql} order by created_at desc, title asc`,
    values
  );
  return result.rows.map(mapSourceRow);
}

export async function listLocalTextSources(db: Queryable): Promise<Source[]> {
  const result = await db.query<SourceRow>(
    `
      select ${SOURCE_COLUMNS}
      from sources
      where raw_metadata_json ->> 'imported_from' = 'local_txt'
      order by title asc, created_at asc
    `
  );
  return result.rows.map(mapSourceRow);
}

export async function updateSource(db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null> {
  const values: unknown[] = [id];
  const setClauses = buildUpdateSet(input as Record<string, unknown>, [
    { key: "title", column: "title" },
    { key: "personaId", column: "persona_id" },
    { key: "url", column: "url" },
    { key: "sourceName", column: "source_name" },
    { key: "authorOrHost", column: "author_or_host" },
    { key: "publishedAt", column: "published_at" },
    { key: "sourceType", column: "source_type" },
    { key: "primaryOrSecondary", column: "primary_or_secondary" },
    { key: "transcriptAvailable", column: "transcript_available" },
    { key: "transcriptUrl", column: "transcript_url" },
    { key: "videoAudioUrl", column: "video_audio_url" },
    { key: "approximateLength", column: "approximate_length" },
    { key: "topicTags", column: "topic_tags" },
    { key: "relevanceScore", column: "relevance_score" },
    { key: "includeInCorpus", column: "include_in_corpus" },
    { key: "inclusionReason", column: "inclusion_reason" },
    { key: "mainText", column: "main_text" },
    { key: "rawMetadataJson", column: "raw_metadata_json" }
  ], values);

  if (setClauses.length === 0) {
    return getSourceById(db, id);
  }

  const result = await db.query<SourceRow>(
    `update sources set ${setClauses.join(", ")} where id = $1 returning ${SOURCE_COLUMNS}`,
    values
  );

  return result.rows[0] ? mapSourceRow(result.rows[0]) : null;
}

export async function deleteSource(db: Queryable, id: string): Promise<boolean> {
  const result = await db.query("delete from sources where id = $1", [id]);
  return result.rowCount === 1;
}

function mapSourceRow(row: SourceRow | undefined): Source {
  if (!row) {
    throw new Error("Expected source row.");
  }

  return {
    id: row.id,
    personaId: row.persona_id,
    title: row.title,
    url: row.url,
    sourceName: row.source_name,
    authorOrHost: row.author_or_host,
    publishedAt: row.published_at,
    sourceType: row.source_type,
    primaryOrSecondary: row.primary_or_secondary,
    transcriptAvailable: row.transcript_available,
    transcriptUrl: row.transcript_url,
    videoAudioUrl: row.video_audio_url,
    approximateLength: row.approximate_length,
    topicTags: row.topic_tags,
    relevanceScore: row.relevance_score,
    includeInCorpus: row.include_in_corpus,
    inclusionReason: row.inclusion_reason,
    mainText: row.main_text,
    rawMetadataJson: row.raw_metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
