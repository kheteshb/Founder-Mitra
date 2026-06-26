import {
  createSource,
  deleteSource,
  getSourceById,
  getSourceByUrl,
  sourceExistsByUrl,
  updateSource
} from "./repositories/sources";
import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import {
  getCurrentDatabaseName,
  getMissingSourceColumns,
  getSourceColumns,
  sourcesTableExists
} from "./sourceSchema";

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);
  let createdSourceId: string | undefined;

  try {
    const databaseName = await getCurrentDatabaseName(pool);
    const hasSources = await sourcesTableExists(pool);
    const columns = hasSources ? await getSourceColumns(pool) : [];
    const missingColumns = getMissingSourceColumns(columns);

    console.log("Sources verification");
    console.log(`Database: ${databaseName}`);
    console.log(`sources table: ${hasSources ? "exists" : "missing"}`);

    if (!hasSources) {
      throw new Error("sources table is missing. Run npm run db:migrate first.");
    }

    if (missingColumns.length > 0) {
      throw new Error(`sources table is missing required columns: ${missingColumns.join(", ")}`);
    }

    const testUrl = `https://example.com/sama-mentor-source-verify-${Date.now()}`;
    const created = await createSource(pool, {
      personaId: "sama",
      title: "Temporary Sama Mentor Source Verification",
      url: testUrl,
      sourceName: "Verification",
      sourceType: "verification",
      primaryOrSecondary: "primary",
      transcriptAvailable: false,
      topicTags: ["verification"],
      includeInCorpus: "no",
      mainText: "Temporary source text for repository verification.",
      rawMetadataJson: {
        temporary: true
      }
    });
    createdSourceId = created.id;
    console.log(`insert: ok (${created.id})`);

    const existsByUrl = await sourceExistsByUrl(pool, testUrl);
    if (!existsByUrl) {
      throw new Error("sourceExistsByUrl failed for inserted source.");
    }
    console.log("exists by url: ok");

    const byUrl = await getSourceByUrl(pool, testUrl);
    if (!byUrl || byUrl.id !== created.id) {
      throw new Error("getSourceByUrl failed for inserted source.");
    }
    console.log("read by url: ok");

    const updated = await updateSource(pool, created.id, {
      title: "Updated Temporary Sama Mentor Source Verification",
      mainText: "Updated temporary source text."
    });
    if (!updated || updated.title !== "Updated Temporary Sama Mentor Source Verification") {
      throw new Error("updateSource failed for inserted source.");
    }
    console.log("update: ok");

    const byId = await getSourceById(pool, created.id);
    if (!byId || byId.mainText !== "Updated temporary source text.") {
      throw new Error("getSourceById failed after update.");
    }
    console.log("read by id: ok");

    const deleted = await deleteSource(pool, created.id);
    createdSourceId = undefined;
    if (!deleted) {
      throw new Error("deleteSource returned false for inserted source.");
    }
    console.log("delete: ok");

    const afterDelete = await getSourceByUrl(pool, testUrl);
    if (afterDelete) {
      throw new Error("Temporary source still exists after delete.");
    }
    console.log("cleanup: ok");
    console.log("Sources verification passed.");
  } finally {
    if (createdSourceId) {
      await deleteSource(pool, createdSourceId).catch(() => undefined);
    }

    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
