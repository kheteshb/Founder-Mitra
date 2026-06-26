import type { Queryable } from "./types";

export interface ContextSourceChunkSearchInput {
  query: string;
  limit: number;
}

export interface ContextSourceChunkRow {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string;
  sourceType?: string | null;
  chunkIndex: number;
  text: string;
  originalTextLength?: number;
}

interface ContextSourceChunkDbRow {
  source_id: string;
  source_title: string;
  source_url: string;
  source_type: string | null;
  main_text: string;
  main_text_length: number;
}

export async function searchSourceChunksForContext(
  db: Queryable,
  input: ContextSourceChunkSearchInput
): Promise<ContextSourceChunkRow[]> {
  const terms = getSearchTerms(input.query);
  const patterns = terms.length > 0 ? terms.map((term) => `%${term}%`) : ["%"];
  const result = await db.query<ContextSourceChunkDbRow>(
    `
      select
        s.id as source_id,
        s.title as source_title,
        coalesce(s.url, '') as source_url,
        s.source_type,
        s.main_text,
        length(s.main_text) as main_text_length
      from sources s
      where
        s.persona_id = 'sama'
        and s.main_text is not null
        and length(s.main_text) > 0
        and (
          s.main_text ilike any($1::text[])
          or s.title ilike any($1::text[])
          or coalesce(s.source_type, '') ilike any($1::text[])
          or array_to_string(s.topic_tags, ' ') ilike any($1::text[])
        )
      order by
        case when s.include_in_corpus = 'yes' then 0 else 1 end,
        coalesce(s.relevance_score, 0) desc,
        s.title asc
      limit $2
    `,
    [patterns, input.limit]
  );

  return result.rows.map((row) => ({
    chunkId: `source:${row.source_id}`,
    sourceId: row.source_id,
    sourceTitle: row.source_title,
    sourceUrl: row.source_url,
    sourceType: row.source_type,
    chunkIndex: 0,
    text: makeExcerpt(row.main_text, terms),
    originalTextLength: row.main_text_length
  }));
}

function getSearchTerms(query: string): string[] {
  return Array.from(new Set(query
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s']/gu, " ")
    .split(/\s+/u)
    .filter((term) => term.length > 2)
    .filter((term) => !STOP_WORDS.has(term))
    .slice(0, 10)));
}

function makeExcerpt(text: string, terms: string[], maxChars = 1200): string {
  const normalizedText = text.replace(/\s+/gu, " ").trim();

  if (normalizedText.length <= maxChars) {
    return normalizedText;
  }

  const lowerText = normalizedText.toLowerCase();
  const firstMatch = terms
    .map((term) => lowerText.indexOf(term.toLowerCase()))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, firstMatch - Math.floor(maxChars / 3));
  const end = Math.min(normalizedText.length, start + maxChars);
  const prefix = start > 0 ? "... " : "";
  const suffix = end < normalizedText.length ? " ..." : "";

  return `${prefix}${normalizedText.slice(start, end).trim()}${suffix}`;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "from",
  "what",
  "would",
  "should",
  "about",
  "according",
  "public",
  "thinking",
  "based",
  "original",
  "material",
  "source",
  "sources",
  "sam",
  "say"
]);
