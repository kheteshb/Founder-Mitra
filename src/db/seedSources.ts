import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import { createSource, getSourceByUrl } from "./repositories/sources";

const SAMPLE_URL = "https://example.com/sample-sam-source";

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const existing = await getSourceByUrl(pool, SAMPLE_URL);

    if (existing) {
      console.log(`Sample source already exists: ${existing.id}`);
      return;
    }

    const source = await createSource(pool, {
      personaId: "sama",
      title: "Sample Sam Altman Source",
      url: SAMPLE_URL,
      sourceType: "sample",
      primaryOrSecondary: "primary",
      topicTags: ["founders", "startups"],
      includeInCorpus: "maybe",
      mainText: "Sample source text for DB verification.",
      rawMetadataJson: {
        sample: true
      }
    });

    console.log(`Sample source inserted: ${source.id}`);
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
