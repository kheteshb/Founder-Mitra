import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import {
  formatSourceColumns,
  getCurrentDatabaseName,
  getMissingSourceColumns,
  getSourceColumns,
  getSourceIndexes,
  sourcesTableExists
} from "./sourceSchema";

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const databaseName = await getCurrentDatabaseName(pool);
    const hasSources = await sourcesTableExists(pool);

    console.log("Database check");
    console.log(`Database: ${databaseName}`);
    console.log(`sources table: ${hasSources ? "exists" : "missing"}`);

    if (!hasSources) {
      return;
    }

    const columns = await getSourceColumns(pool);
    const indexes = await getSourceIndexes(pool);
    const missingColumns = getMissingSourceColumns(columns);

    console.log("sources columns:");
    for (const line of formatSourceColumns(columns)) {
      console.log(`- ${line}`);
    }

    console.log("sources indexes:");
    for (const index of indexes) {
      console.log(`- ${index.indexName}: ${index.indexDefinition}`);
    }

    console.log(`required columns: ${missingColumns.length === 0 ? "ok" : `missing ${missingColumns.join(", ")}`}`);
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
