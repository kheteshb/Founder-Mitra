import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import { rollbackLatestMigration, runMigrations } from "./migrations";

async function main(): Promise<void> {
  const direction = process.argv[2] ?? "up";
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    if (direction === "down") {
      const rolledBack = await rollbackLatestMigration(pool);
      console.log(rolledBack.length > 0 ? `Rolled back ${rolledBack.join(", ")}` : "No migrations to roll back.");
      return;
    }

    if (direction !== "up") {
      throw new Error(`Unknown migration direction "${direction}". Use "up" or "down".`);
    }

    const applied = await runMigrations(pool);
    console.log(applied.length > 0 ? `Applied ${applied.join(", ")}` : "Database is already up to date.");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
