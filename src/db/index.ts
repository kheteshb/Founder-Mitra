export { closeDatabasePool, createDatabasePool, getDatabasePool, testDatabaseConnection } from "./client";
export { rollbackLatestMigration, runMigrations } from "./migrations";
export * from "./repositories/types";
export * from "./repositories/commitments";
export * from "./repositories/contextSourceChunks";
export * from "./repositories/conversations";
export * from "./repositories/decisions";
export * from "./repositories/documentChunks";
export * from "./repositories/memory";
export * from "./repositories/memoryDocuments";
export * from "./repositories/personaFiles";
export * from "./repositories/personaSourceChunks";
export * from "./repositories/sourceDocuments";
export * from "./repositories/sources";

export interface DatabaseStatus {
  configured: boolean;
}

export function getDatabaseStatus(databaseUrl?: string): DatabaseStatus {
  return {
    configured: Boolean(databaseUrl)
  };
}
