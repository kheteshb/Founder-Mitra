import { promises as fs } from "node:fs";

import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import { listLocalTextSources } from "./repositories/sources";

interface CountRow {
  total_sama_sources: string;
}

interface SourceTextDiagnosticRow {
  id: string;
  title: string;
  fileName: string | null;
  originalFilePath: string | null;
  metadataFileSizeBytes: number | null;
  actualFileSizeBytes: number | null;
  actualFileTextLength: number | null;
  mainTextLength: number;
  exactMatch: boolean | null;
  first120Chars: string;
}

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const countResult = await pool.query<CountRow>(
      `select count(*)::text as total_sama_sources from sources where persona_id = 'sama'`
    );
    const totalSamaSources = Number(countResult.rows[0]?.total_sama_sources ?? 0);
    const localSources = await listLocalTextSources(pool);
    const comparisons = await Promise.all(localSources.map(compareSourceText));
    const mainTextNullCount = localSources.filter((source) => source.mainText === null).length;
    const shortMainTextCount = localSources.filter((source) => (source.mainText?.length ?? 0) < 500).length;
    const suspiciousRows = comparisons
      .filter((row) => {
        return row.mainTextLength < 500 || row.exactMatch === false;
      })
      .sort((left, right) => {
        if (left.exactMatch !== right.exactMatch) {
          return left.exactMatch === false ? -1 : 1;
        }
        return left.mainTextLength - right.mainTextLength;
      })
      .slice(0, 10);

    console.log("Source text diagnosis");
    console.log(`Total sources where persona_id='sama': ${totalSamaSources}`);
    console.log(`Total sources imported_from='local_txt': ${localSources.length}`);
    console.log(`Count where main_text is null: ${mainTextNullCount}`);
    console.log(`Count where length(main_text) < 500: ${shortMainTextCount}`);
    console.log("");
    console.log("Top suspicious rows:");

    if (suspiciousRows.length === 0) {
      console.log("- none");
    } else {
      for (const row of suspiciousRows) {
        console.log(`- id: ${row.id}`);
        console.log(`  title: ${row.title}`);
        console.log(`  file_name: ${row.fileName ?? "unknown"}`);
        console.log(`  original_file_path: ${row.originalFilePath ?? "missing"}`);
        console.log(`  file_size_bytes(metadata): ${row.metadataFileSizeBytes ?? "unknown"}`);
        console.log(`  file_size_bytes(actual): ${row.actualFileSizeBytes ?? "missing"}`);
        console.log(`  actual_file_text_length: ${row.actualFileTextLength ?? "missing"}`);
        console.log(`  main_text_length: ${row.mainTextLength}`);
        console.log(`  exact_file_match: ${row.exactMatch === null ? "unknown" : row.exactMatch ? "yes" : "no"}`);
        console.log(`  first_120_chars: ${JSON.stringify(row.first120Chars)}`);
      }
    }
  } finally {
    await pool.end();
  }
}

async function compareSourceText(source: Awaited<ReturnType<typeof listLocalTextSources>>[number]): Promise<SourceTextDiagnosticRow> {
  const originalFilePath = getStringMetadata(source.rawMetadataJson.original_file_path);
  let actualFileSizeBytes: number | null = null;
  let actualFileTextLength: number | null = null;
  let exactMatch: boolean | null = null;

  if (originalFilePath) {
    try {
      const [stat, content] = await Promise.all([
        fs.stat(originalFilePath),
        fs.readFile(originalFilePath, "utf8")
      ]);
      actualFileSizeBytes = stat.size;
      actualFileTextLength = content.length;
      exactMatch = source.mainText === content;
    } catch {
      exactMatch = false;
    }
  }

  return {
    id: source.id,
    title: source.title,
    fileName: getStringMetadata(source.rawMetadataJson.file_name),
    originalFilePath,
    metadataFileSizeBytes: getNumberMetadata(source.rawMetadataJson.file_size_bytes),
    actualFileSizeBytes,
    actualFileTextLength,
    mainTextLength: source.mainText?.length ?? 0,
    exactMatch,
    first120Chars: (source.mainText ?? "").slice(0, 120)
  };
}

function getStringMetadata(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function getNumberMetadata(value: unknown): number | null {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : null;
  }

  return null;
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
