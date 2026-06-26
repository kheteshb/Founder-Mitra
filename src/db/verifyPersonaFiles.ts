import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";

const REQUIRED_COLUMNS = [
  "id",
  "persona_id",
  "title",
  "slug",
  "category",
  "main_text",
  "is_foundational",
  "source_type",
  "raw_metadata_json",
  "created_at",
  "updated_at"
];

interface PersonaFileVerificationRow {
  id: string;
  persona_id: string;
  title: string | null;
  slug: string | null;
  category: string | null;
  main_text: string | null;
  is_foundational: boolean;
  raw_metadata_json: Record<string, unknown>;
}

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const exists = await tableExists(pool);
    console.log("Persona files verification");
    console.log(`persona_files table: ${exists ? "exists" : "missing"}`);

    if (!exists) {
      throw new Error("persona_files table is missing. Run npm run db:migrate first.");
    }

    const columns = await getColumns(pool);
    const missingColumns = REQUIRED_COLUMNS.filter((column) => !columns.includes(column));
    console.log(`required columns: ${missingColumns.length === 0 ? "ok" : `missing ${missingColumns.join(", ")}`}`);

    if (missingColumns.length > 0) {
      throw new Error(`persona_files is missing required columns: ${missingColumns.join(", ")}`);
    }

    const result = await pool.query<PersonaFileVerificationRow>(
      `
        select id, persona_id, title, slug, category, main_text, is_foundational, raw_metadata_json
        from persona_files
        where persona_id = 'sama'
        order by category nulls last, title
      `
    );
    let failures = 0;

    console.log(`persona_id=sama count: ${result.rows.length}`);
    console.log("Persona files:");

    for (const row of result.rows) {
      const mainText = row.main_text ?? "";
      const originalFilePath = typeof row.raw_metadata_json?.original_file_path === "string"
        ? row.raw_metadata_json.original_file_path
        : "";
      const rowFailures: string[] = [];

      if (!row.title?.trim()) {
        rowFailures.push("missing title");
      }

      if (!row.slug?.trim()) {
        rowFailures.push("missing slug");
      }

      if (!mainText.trim()) {
        rowFailures.push("missing main_text");
      }

      if (mainText.length <= 100) {
        rowFailures.push("main_text length <= 100");
      }

      if (originalFilePath && mainText === originalFilePath) {
        rowFailures.push("main_text is file path");
      }

      console.log(`- ${row.title ?? "untitled"} | category=${row.category ?? "null"} | foundational=${row.is_foundational ? "yes" : "no"} | slug=${row.slug ?? "missing"} | chars=${mainText.length}`);

      if (rowFailures.length > 0) {
        failures += 1;
        console.log(`  FAIL: ${rowFailures.join("; ")}`);
      }
    }

    if (failures > 0) {
      throw new Error(`Persona files verification failed for ${failures} row(s).`);
    }

    console.log("Persona files verification passed.");
  } finally {
    await pool.end();
  }
}

async function tableExists(db: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<{ exists: boolean }> }> }): Promise<boolean> {
  const result = await db.query(
    `select exists (
      select 1
      from information_schema.tables
      where table_name = 'persona_files'
    )`
  );
  return Boolean(result.rows[0]?.exists);
}

async function getColumns(db: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<{ column_name: string }> }> }): Promise<string[]> {
  const result = await db.query(
    `
      select column_name
      from information_schema.columns
      where table_name = 'persona_files'
    `
  );
  return result.rows.map((row) => row.column_name);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
