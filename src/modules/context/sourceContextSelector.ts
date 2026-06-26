import { searchSourceChunksForContext } from "../../db/repositories/contextSourceChunks";
import type { ContextSourceChunkRow } from "../../db/repositories/contextSourceChunks";
import type { Queryable } from "../../db/repositories/types";
import type { ContextSourceChunk } from "./contextTypes";
import type { IntentClassification } from "./intentTypes";

export interface SourceContextRepository {
  searchSourceChunksForContext(
    db: Queryable,
    input: { query: string; limit: number }
  ): Promise<ContextSourceChunkRow[]>;
}

const defaultRepository: SourceContextRepository = {
  searchSourceChunksForContext
};

export class SourceContextSelector {
  private readonly db: Queryable;

  private readonly repository: SourceContextRepository;

  public constructor(db: Queryable, repository: SourceContextRepository = defaultRepository) {
    this.db = db;
    this.repository = repository;
  }

  public async selectSourceChunks(input: {
    userMessage: string;
    intent: IntentClassification;
    includeSources?: boolean;
    debug?: boolean;
    limit?: number;
  }): Promise<ContextSourceChunk[]> {
    if (!shouldIncludeSourceChunks(input.userMessage, input.intent, input.includeSources, input.debug)) {
      return [];
    }

    const rows = await this.repository.searchSourceChunksForContext(this.db, {
      query: input.userMessage,
      limit: input.limit ?? 5
    });

    return rows.map((row) => ({
      chunk_id: row.chunkId,
      source_id: row.sourceId,
      source_title: row.sourceTitle,
      source_url: row.sourceUrl,
      source_type: row.sourceType,
      chunk_index: row.chunkIndex,
      text: row.text,
      excerpt_length: row.text.length,
      truncated: row.originalTextLength ? row.text.length < row.originalTextLength : false,
      original_text_length: row.originalTextLength ?? row.text.length,
      relevance_reason: "Matched source grounding request with simple search over sources.main_text and source metadata."
    }));
  }
}

export function shouldIncludeSourceChunks(
  userMessage: string,
  intent: IntentClassification,
  includeSources?: boolean,
  debug?: boolean
): boolean {
  const normalized = userMessage.toLowerCase();
  return Boolean(
    includeSources ||
      intent.primary_intent === "source_grounding" ||
      normalized.includes("according to sam") ||
      normalized.includes("from sources") ||
      normalized.includes("what did sam say") ||
      normalized.includes("based on original material") ||
      normalized.includes("evidence") ||
      normalized.includes("quote") ||
      normalized.includes("source")
  );
}
