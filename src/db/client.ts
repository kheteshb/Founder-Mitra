import { Pool } from "pg";

import { loadConfig } from "../config/env";
import { ConfigurationError, DatabaseError } from "../core/errors";

let pool: Pool | undefined;

export function createDatabasePool(databaseUrl?: string): Pool {
  if (!databaseUrl) {
    throw new ConfigurationError("DATABASE_URL is required for database operations.");
  }

  return new Pool({
    connectionString: databaseUrl
  });
}

export function getDatabasePool(): Pool {
  if (!pool) {
    const config = loadConfig({ requireServices: ["database"] });
    pool = createDatabasePool(config.databaseUrl);
  }

  return pool;
}

export async function closeDatabasePool(): Promise<void> {
  if (!pool) {
    return;
  }

  await pool.end();
  pool = undefined;
}

export async function testDatabaseConnection(databaseUrl?: string): Promise<boolean> {
  const testPool = createDatabasePool(databaseUrl);

  try {
    await testPool.query("select 1");
    return true;
  } catch (error) {
    throw new DatabaseError("Unable to connect to PostgreSQL.", error);
  } finally {
    await testPool.end();
  }
}
