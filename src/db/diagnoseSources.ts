import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";

interface SourceDiagnosisRow {
  total_sama_sources: string;
  essay_sources: string;
  youtube_transcript_sources: string;
  rows_with_main_text: string;
  rows_main_text_short: string;
}

interface CountRow {
  count: string;
}

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const [counts, hashDuplicates, titleDuplicates] = await Promise.all([
      pool.query<SourceDiagnosisRow>(`
        select
          count(*) filter (where persona_id = 'sama')::text as total_sama_sources,
          count(*) filter (where persona_id = 'sama' and source_type = 'essay')::text as essay_sources,
          count(*) filter (where persona_id = 'sama' and source_type = 'youtube_transcript')::text as youtube_transcript_sources,
          count(*) filter (where persona_id = 'sama' and main_text is not null and length(main_text) > 0)::text as rows_with_main_text,
          count(*) filter (where persona_id = 'sama' and coalesce(length(main_text), 0) < 500)::text as rows_main_text_short
        from sources
      `),
      pool.query<CountRow>(`
        select count(*)::text as count
        from (
          select raw_metadata_json ->> 'content_hash' as content_hash
          from sources
          where persona_id = 'sama'
            and raw_metadata_json ->> 'content_hash' is not null
            and raw_metadata_json ->> 'content_hash' <> ''
          group by raw_metadata_json ->> 'content_hash'
          having count(*) > 1
        ) duplicate_hashes
      `),
      pool.query<CountRow>(`
        select count(*)::text as count
        from (
          select persona_id, source_type, lower(title) as normalized_title
          from sources
          where persona_id = 'sama'
          group by persona_id, source_type, lower(title)
          having count(*) > 1
        ) duplicate_titles
      `)
    ]);

    const row = counts.rows[0];
    console.log("Sources diagnosis");
    console.log(`Total sources where persona_id='sama': ${Number(row?.total_sama_sources ?? 0)}`);
    console.log(`Total essay sources: ${Number(row?.essay_sources ?? 0)}`);
    console.log(`Total youtube_transcript sources: ${Number(row?.youtube_transcript_sources ?? 0)}`);
    console.log(`Rows with main_text not null: ${Number(row?.rows_with_main_text ?? 0)}`);
    console.log(`Rows where main_text length < 500: ${Number(row?.rows_main_text_short ?? 0)}`);
    console.log(`Duplicate count by content_hash: ${Number(hashDuplicates.rows[0]?.count ?? 0)}`);
    console.log(`Duplicate count by persona_id + source_type + title: ${Number(titleDuplicates.rows[0]?.count ?? 0)}`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
