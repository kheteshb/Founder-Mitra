import { createDatabasePool } from "../../db/client";
import { loadConfig } from "../../config/env";
import { DEFAULT_MEMORY_OWNER_ID } from "./memoryDocumentTemplates";
import { MemoryDocumentService } from "./memoryDocumentService";

export interface MemoryDocsInitOptions {
  ownerId?: string;
}

export function parseMemoryDocsInitArgs(args: string[]): MemoryDocsInitOptions {
  const options: MemoryDocsInitOptions = {};

  for (const arg of args) {
    const [key, value] = arg.split("=", 2);

    if ((key === "--owner-id" || key === "--owner_id") && value) {
      options.ownerId = value;
      continue;
    }

    throw new Error(`Unknown or invalid argument "${arg}".`);
  }

  return options;
}

export async function runMemoryDocsInitCli(args: string[]): Promise<string> {
  const options = parseMemoryDocsInitArgs(args);
  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const ownerId = options.ownerId ?? DEFAULT_MEMORY_OWNER_ID;
    const service = new MemoryDocumentService({ db });
    const documents = await service.initDefaultMemoryDocuments(ownerId);

    return [
      "Memory documents initialized",
      `owner_id: ${ownerId}`,
      `documents: ${documents.length}`,
      ...documents.map((document) => `- ${document.slug} | ${document.memoryType} | ${document.title}`)
    ].join("\n");
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  runMemoryDocsInitCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run memory-docs:init -- [--owner-id=cosmicq_founder]");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
