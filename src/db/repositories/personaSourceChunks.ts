import type { Queryable } from "./types";

export interface PersonaSourceChunkQuery {
  preferredTopicTags: string[];
  preferredSourceTypes: string[];
  maxChunks: number;
}

export interface PersonaSourceChunkRow {
  chunkId: string;
  sourceDocumentId: string;
  chunkIndex: number;
  chunkText: string;
  tokenCountEstimate: number | null;
  chunkMetadataJson: Record<string, unknown>;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string;
  sourceName: string | null;
  authorOrHost: string | null;
  sourceType: string | null;
  primaryOrSecondary: string | null;
  topicTags: string[];
  relevanceScore: number | null;
  includeInCorpus: string;
  documentContentType: string;
}

interface PersonaSourceChunkDbRow {
  chunk_id: string;
  source_document_id: string;
  chunk_index: number;
  chunk_text: string;
  token_count_estimate: number | null;
  chunk_metadata_json: Record<string, unknown>;
  source_id: string;
  source_title: string;
  source_url: string;
  source_name: string | null;
  author_or_host: string | null;
  source_type: string | null;
  primary_or_secondary: string | null;
  topic_tags: string[];
  relevance_score: number | null;
  include_in_corpus: string;
  document_content_type: string;
}

export async function listChunksForPersonaCategory(
  db: Queryable,
  query: PersonaSourceChunkQuery
): Promise<PersonaSourceChunkRow[]> {
  const result = await db.query<PersonaSourceChunkDbRow>(
    `
      select
        dc.id as chunk_id,
        dc.source_document_id,
        dc.chunk_index,
        dc.text as chunk_text,
        dc.token_count_estimate,
        dc.metadata_json as chunk_metadata_json,
        s.id as source_id,
        s.title as source_title,
        coalesce(s.url, '') as source_url,
        s.source_name,
        s.author_or_host,
        s.source_type,
        s.primary_or_secondary,
        s.topic_tags,
        s.relevance_score,
        s.include_in_corpus,
        sd.content_type as document_content_type
      from document_chunks dc
      join source_documents sd on sd.id = dc.source_document_id
      join sources s on s.id = sd.source_id
      where coalesce(s.include_in_corpus, 'maybe') <> 'no'
      order by
        case when s.include_in_corpus = 'yes' then 0 else 1 end,
        cardinality(array(select unnest(s.topic_tags) intersect select unnest($1::text[]))) desc,
        coalesce(s.relevance_score, 0) desc,
        case when s.source_type = any($2::text[]) then 0 else 1 end,
        case when s.primary_or_secondary = 'primary' then 0 else 1 end,
        dc.created_at asc,
        dc.chunk_index asc
      limit $3
    `,
    [query.preferredTopicTags, query.preferredSourceTypes, query.maxChunks * 4]
  );

  return result.rows.map(mapPersonaSourceChunkRow);
}

export async function getSourceMetadataForChunks(
  db: Queryable,
  chunkIds: string[]
): Promise<PersonaSourceChunkRow[]> {
  if (chunkIds.length === 0) {
    return [];
  }

  const result = await db.query<PersonaSourceChunkDbRow>(
    `
      select
        dc.id as chunk_id,
        dc.source_document_id,
        dc.chunk_index,
        dc.text as chunk_text,
        dc.token_count_estimate,
        dc.metadata_json as chunk_metadata_json,
        s.id as source_id,
        s.title as source_title,
        coalesce(s.url, '') as source_url,
        s.source_name,
        s.author_or_host,
        s.source_type,
        s.primary_or_secondary,
        s.topic_tags,
        s.relevance_score,
        s.include_in_corpus,
        sd.content_type as document_content_type
      from document_chunks dc
      join source_documents sd on sd.id = dc.source_document_id
      join sources s on s.id = sd.source_id
      where dc.id = any($1::uuid[])
      order by s.title asc, dc.chunk_index asc
    `,
    [chunkIds]
  );

  return result.rows.map(mapPersonaSourceChunkRow);
}

function mapPersonaSourceChunkRow(row: PersonaSourceChunkDbRow): PersonaSourceChunkRow {
  return {
    chunkId: row.chunk_id,
    sourceDocumentId: row.source_document_id,
    chunkIndex: row.chunk_index,
    chunkText: row.chunk_text,
    tokenCountEstimate: row.token_count_estimate,
    chunkMetadataJson: row.chunk_metadata_json,
    sourceId: row.source_id,
    sourceTitle: row.source_title,
    sourceUrl: row.source_url,
    sourceName: row.source_name,
    authorOrHost: row.author_or_host,
    sourceType: row.source_type,
    primaryOrSecondary: row.primary_or_secondary,
    topicTags: row.topic_tags,
    relevanceScore: row.relevance_score,
    includeInCorpus: row.include_in_corpus,
    documentContentType: row.document_content_type
  };
}
