import { promises as fs } from "node:fs";

import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import { listLocalTextSources, type Source } from "./repositories/sources";
import { hashText } from "../modules/sources/textSourceImportService";

const SAMPLE_SIZE = 5;

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const sources = await listLocalTextSources(pool);
    const selection = await selectVerificationSample(sources);
    const sample = selection.sample;
    let failures = 0;

    console.log("Source text verification");
    console.log(`Local txt sources: ${sources.length}`);
    console.log(`Rows with existing original files: ${selection.availableCount}`);
    console.log(`Rows with missing original files skipped from sample: ${selection.missingCount}`);
    console.log(`Sample size: ${sample.length}`);

    if (sample.length === 0) {
      throw new Error("No local_txt sources with existing original files are available for verification.");
    }

    for (const source of sample) {
      const originalFilePath = getStringMetadata(source.rawMetadataJson.original_file_path);

      if (!originalFilePath) {
        failures += 1;
        console.log(`- FAIL ${source.title}: missing raw_metadata_json.original_file_path`);
        continue;
      }

      try {
        const fileContent = await fs.readFile(originalFilePath, "utf8");
        const dbContent = source.mainText ?? "";
        const contentHash = getStringMetadata(source.rawMetadataJson.content_hash);
        const expectedHash = hashText(fileContent);
        const textMatches = dbContent === fileContent;
        const hashMatches = contentHash === expectedHash;
        const notPathOnly = dbContent !== originalFilePath;
        const notTitleOnly = dbContent !== source.title;
        const matches = textMatches && hashMatches && notPathOnly && notTitleOnly;
        console.log(`- ${matches ? "OK" : "FAIL"} ${source.title}: db=${dbContent.length} chars file=${fileContent.length} chars`);

        if (!matches) {
          failures += 1;
          console.log(`  file: ${originalFilePath}`);
          console.log(`  text_match: ${textMatches ? "yes" : "no"}`);
          console.log(`  hash_match: ${hashMatches ? "yes" : "no"}`);
          console.log(`  path_only_main_text: ${notPathOnly ? "no" : "yes"}`);
          console.log(`  title_only_main_text: ${notTitleOnly ? "no" : "yes"}`);
          console.log(`  db first 120: ${JSON.stringify(dbContent.slice(0, 120))}`);
          console.log(`  file first 120: ${JSON.stringify(fileContent.slice(0, 120))}`);
        }
      } catch (error) {
        failures += 1;
        console.log(`- FAIL ${source.title}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (failures > 0) {
      throw new Error(`Source text verification failed for ${failures} sampled source(s).`);
    }

    console.log("Source text verification passed.");
  } finally {
    await pool.end();
  }
}

async function selectVerificationSample(sources: Source[]): Promise<{
  sample: Source[];
  availableCount: number;
  missingCount: number;
}> {
  const availability = await Promise.all(sources.map(async (source) => {
    const originalFilePath = getStringMetadata(source.rawMetadataJson.original_file_path);
    if (!originalFilePath) {
      return { source, available: false };
    }

    try {
      await fs.access(originalFilePath);
      return { source, available: true };
    } catch {
      return { source, available: false };
    }
  }));
  const availableSources = availability
    .filter((entry) => entry.available)
    .map((entry) => entry.source);
  const howToBeSuccessful = availableSources.find((source) => source.title.toLowerCase().includes("how to be successful"));
  const youtubeSource = availableSources.find((source) => source.sourceType === "youtube_transcript");
  const essaySource = availableSources.find((source) => source.sourceType === "essay");
  const sample: Source[] = [];

  if (howToBeSuccessful) {
    sample.push(howToBeSuccessful);
  }

  for (const source of [youtubeSource, essaySource]) {
    if (source && !sample.some((existing) => existing.id === source.id)) {
      sample.push(source);
    }
  }

  for (const source of availableSources) {
    if (sample.length >= SAMPLE_SIZE) {
      break;
    }

    if (!sample.some((existing) => existing.id === source.id)) {
      sample.push(source);
    }
  }

  return {
    sample,
    availableCount: availableSources.length,
    missingCount: availability.length - availableSources.length
  };
}

function getStringMetadata(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
