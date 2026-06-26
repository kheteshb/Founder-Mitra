import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";

const SEARCH_QUERIES = [
  "ambition",
  "fundraising",
  "product",
  "team hiring",
  "founder advice",
  "worldview",
  "communication style",
  "contradictions",
  "situation responses"
];

interface SourceTypeCountRow {
  source_type: string | null;
  count: string;
}

interface SourceSummaryRow {
  total_sama_sources: string;
  rows_with_main_text: string;
  rows_main_text_short: string;
}

interface CountRow {
  count: string;
}

interface SourceSampleRow {
  id: string;
  title: string;
  source_type: string | null;
  main_text_length: number;
  preview: string;
}

interface PersonaFileRow {
  id: string;
  title: string;
  slug: string;
  category: string | null;
  is_foundational: boolean;
  main_text: string;
  main_text_length: number;
}

interface SearchMatchRow {
  title: string;
  slug?: string;
  source_type?: string | null;
  category?: string | null;
  main_text_length: number;
  preview: string;
}

interface Issue {
  area: "sources" | "persona_files" | "retrieval";
  message: string;
}

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);
  const issues: Issue[] = [];

  try {
    console.log("Sama knowledge base verification");
    console.log("");

    const sourceReady = await printSourceReadiness(pool, issues);
    console.log("");

    const personaReady = await printPersonaReadiness(pool, issues);
    console.log("");

    const retrievalReady = await printRetrievalReadiness(pool, issues);
    console.log("");

    console.log("Final readiness");
    console.log(`Sources ready: ${sourceReady ? "yes" : "no"}`);
    console.log(`Persona files ready: ${personaReady ? "yes" : "no"}`);
    console.log(`Retrieval ready: ${retrievalReady ? "yes" : "no"}`);

    if (issues.length === 0) {
      console.log("Issues found: none");
    } else {
      console.log("Issues found:");
      for (const issue of issues) {
        console.log(`- ${issue.area}: ${issue.message}`);
      }
    }

    console.log(`Recommended next step: ${sourceReady && personaReady && retrievalReady
      ? "Start chunking source and persona text for retrieval, then wire the context engine to use chunk-level search."
      : "Fix the listed data readiness issues, then rerun npm run kb:verify."}`);
  } finally {
    await pool.end();
  }
}

async function printSourceReadiness(
  db: { query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }> },
  issues: Issue[]
): Promise<boolean> {
  const [summary, byType, duplicateHash, essaySamples, youtubeSamples] = await Promise.all([
    db.query<SourceSummaryRow>(`
      select
        count(*) filter (where persona_id = 'sama')::text as total_sama_sources,
        count(*) filter (where persona_id = 'sama' and main_text is not null and length(main_text) > 0)::text as rows_with_main_text,
        count(*) filter (where persona_id = 'sama' and coalesce(length(main_text), 0) < 500)::text as rows_main_text_short
      from sources
    `),
    db.query<SourceTypeCountRow>(`
      select source_type, count(*)::text as count
      from sources
      where persona_id = 'sama'
      group by source_type
      order by count(*) desc, source_type nulls last
    `),
    db.query<CountRow>(`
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
    getSourceSamples(db, "essay"),
    getSourceSamples(db, "youtube_transcript")
  ]);

  const row = summary.rows[0];
  const totalSources = Number(row?.total_sama_sources ?? 0);
  const rowsWithMainText = Number(row?.rows_with_main_text ?? 0);
  const rowsShort = Number(row?.rows_main_text_short ?? 0);
  const duplicateHashCount = Number(duplicateHash.rows[0]?.count ?? 0);

  console.log("1. Sources table");
  console.log(`Total rows for persona_id='sama': ${totalSources}`);
  console.log("Count by source_type:");
  for (const sourceType of byType.rows) {
    console.log(`- ${sourceType.source_type ?? "null"}: ${Number(sourceType.count)}`);
  }
  console.log(`Rows with main_text not null: ${rowsWithMainText}`);
  console.log(`Rows where main_text length < 500: ${rowsShort}`);
  console.log(`Duplicate count by content_hash: ${duplicateHashCount}`);

  printSourceSamples("Sample essay rows", essaySamples.rows);
  printSourceSamples("Sample youtube_transcript rows", youtubeSamples.rows);

  if (totalSources === 0) {
    issues.push({ area: "sources", message: "No Sama sources found." });
  }

  if (rowsWithMainText !== totalSources) {
    issues.push({
      area: "sources",
      message: `${totalSources - rowsWithMainText} source row(s) are missing main_text.`
    });
  }

  if (duplicateHashCount > 0) {
    issues.push({
      area: "sources",
      message: `${duplicateHashCount} duplicate content_hash group(s) found.`
    });
  }

  return totalSources > 0 && rowsWithMainText === totalSources && duplicateHashCount === 0;
}

async function printPersonaReadiness(
  db: { query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }> },
  issues: Issue[]
): Promise<boolean> {
  const result = await db.query<PersonaFileRow>(`
    select
      id,
      title,
      slug,
      category,
      is_foundational,
      main_text,
      length(main_text) as main_text_length
    from persona_files
    where persona_id = 'sama'
    order by category nulls last, title
  `);
  let invalidRows = 0;

  console.log("2. Persona files table");
  console.log(`Total rows for persona_id='sama': ${result.rows.length}`);
  console.log("Persona files:");

  for (const row of result.rows) {
    const short = row.main_text_length < 500;
    const pathLike = looksLikeFilePath(row.main_text);
    const flags = [
      short ? "very_short_text" : "",
      pathLike ? "path_like_main_text" : ""
    ].filter(Boolean);

    console.log(`- ${row.title} | slug=${row.slug} | category=${row.category ?? "null"} | foundational=${row.is_foundational ? "yes" : "no"} | chars=${row.main_text_length}${flags.length > 0 ? ` | flags=${flags.join(",")}` : ""}`);

    if (short || pathLike || !row.title.trim() || !row.slug.trim()) {
      invalidRows += 1;
    }
  }

  if (result.rows.length === 0) {
    issues.push({ area: "persona_files", message: "No Sama persona files found." });
  }

  if (invalidRows > 0) {
    issues.push({
      area: "persona_files",
      message: `${invalidRows} persona file row(s) are missing required text/title/slug or have suspicious main_text.`
    });
  }

  return result.rows.length > 0 && invalidRows === 0;
}

async function printRetrievalReadiness(
  db: { query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }> },
  issues: Issue[]
): Promise<boolean> {
  let failedQueries = 0;

  console.log("3. Retrieval sanity");

  for (const query of SEARCH_QUERIES) {
    const [personaMatches, sourceMatches] = await Promise.all([
      searchPersonaFiles(db, query),
      searchSources(db, query)
    ]);

    console.log("");
    console.log(`Query: ${query}`);
    console.log("Matching persona_files:");
    if (personaMatches.rows.length === 0) {
      console.log("- none");
    } else {
      for (const match of personaMatches.rows) {
        console.log(`- ${match.title} | slug=${match.slug ?? "n/a"} | category=${match.category ?? "null"} | chars=${match.main_text_length}`);
        console.log(`  preview: ${formatPreview(match.preview)}`);
      }
    }

    console.log("Matching sources:");
    if (sourceMatches.rows.length === 0) {
      console.log("- none");
    } else {
      for (const match of sourceMatches.rows) {
        console.log(`- ${match.title} | type=${match.source_type ?? "null"} | chars=${match.main_text_length}`);
        console.log(`  preview: ${formatPreview(match.preview)}`);
      }
    }

    if (personaMatches.rows.length === 0 && sourceMatches.rows.length === 0) {
      failedQueries += 1;
      issues.push({
        area: "retrieval",
        message: `No matches found for query "${query}".`
      });
    }
  }

  return failedQueries === 0;
}

async function getSourceSamples(
  db: { query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }> },
  sourceType: string
): Promise<{ rows: SourceSampleRow[] }> {
  return db.query<SourceSampleRow>(
    `
      select
        id,
        title,
        source_type,
        length(main_text) as main_text_length,
        left(main_text, 200) as preview
      from sources
      where persona_id = 'sama'
        and source_type = $1
        and main_text is not null
      order by title
      limit 5
    `,
    [sourceType]
  );
}

async function searchPersonaFiles(
  db: { query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }> },
  query: string
): Promise<{ rows: SearchMatchRow[] }> {
  const patterns = makeSearchPatterns(query);
  return db.query<SearchMatchRow>(
    `
      select
        title,
        slug,
        category,
        length(main_text) as main_text_length,
        left(main_text, 200) as preview
      from persona_files
      where persona_id = 'sama'
        and (
          title ilike any($1::text[])
          or slug ilike any($1::text[])
          or coalesce(category, '') ilike any($1::text[])
          or main_text ilike any($1::text[])
        )
      order by is_foundational desc, category nulls last, title
      limit 3
    `,
    [patterns]
  );
}

async function searchSources(
  db: { query: <T>(sql: string, values?: unknown[]) => Promise<{ rows: T[] }> },
  query: string
): Promise<{ rows: SearchMatchRow[] }> {
  const patterns = makeSearchPatterns(query);
  return db.query<SearchMatchRow>(
    `
      select
        title,
        source_type,
        length(main_text) as main_text_length,
        left(main_text, 200) as preview
      from sources
      where persona_id = 'sama'
        and main_text is not null
        and (
          title ilike any($1::text[])
          or coalesce(source_type, '') ilike any($1::text[])
          or array_to_string(topic_tags, ' ') ilike any($1::text[])
          or main_text ilike any($1::text[])
        )
      order by
        case when title ilike any($1::text[]) then 0 else 1 end,
        source_type nulls last,
        title
      limit 3
    `,
    [patterns]
  );
}

function makeSearchPatterns(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .split(/\s+/u)
    .map((token) => token.trim())
    .filter(Boolean);
  return [`%${query}%`, ...tokens.map((token) => `%${token}%`)];
}

function printSourceSamples(label: string, rows: SourceSampleRow[]): void {
  console.log(label);
  if (rows.length === 0) {
    console.log("- none");
    return;
  }

  for (const row of rows) {
    console.log(`- ${row.title} | id=${row.id} | type=${row.source_type ?? "null"} | chars=${row.main_text_length}`);
    console.log(`  preview: ${formatPreview(row.preview)}`);
  }
}

function looksLikeFilePath(text: string): boolean {
  const trimmed = text.trim();
  return /^\/Users\/.+/u.test(trimmed)
    || /^[A-Za-z]:\\/u.test(trimmed)
    || (/\.md$/u.test(trimmed) && !trimmed.includes("\n"));
}

function formatPreview(text: string): string {
  return JSON.stringify(text.replace(/\s+/gu, " ").trim().slice(0, 200));
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
