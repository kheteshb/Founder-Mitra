import { createDatabasePool } from "../../db/client";
import { loadConfig } from "../../config/env";
import { DEFAULT_MEMORY_OWNER_ID } from "./memoryDocumentTemplates";
import { MemoryDocumentService } from "./memoryDocumentService";
import type { MemoryDocument, MemoryDocumentType } from "./memoryDocumentTypes";

export interface MemoryDocsShowOptions {
  ownerId?: string;
  type?: MemoryDocumentType;
}

export function parseMemoryDocsShowArgs(args: string[]): MemoryDocsShowOptions {
  const options: MemoryDocsShowOptions = {};

  for (const arg of args) {
    const [key, value] = arg.split("=", 2);

    if ((key === "--owner-id" || key === "--owner_id") && value) {
      options.ownerId = value;
      continue;
    }

    if (key === "--type" && value) {
      options.type = value as MemoryDocumentType;
      continue;
    }

    throw new Error(`Unknown or invalid argument "${arg}".`);
  }

  return options;
}

export async function runMemoryDocsShowCli(args: string[]): Promise<string> {
  const options = parseMemoryDocsShowArgs(args);
  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const service = new MemoryDocumentService({ db });
    const ownerId = options.ownerId ?? DEFAULT_MEMORY_OWNER_ID;
    const docs: MemoryDocument[] = options.type
      ? [await service.getMemoryDocumentForContext(options.type, ownerId)].filter((doc): doc is MemoryDocument => Boolean(doc))
      : await service.getAllActiveMemoryDocuments(ownerId);

    if (docs.length === 0) {
      return "No memory documents found.";
    }

    return docs.map((doc) => [
      `# ${doc.title}`,
      `slug: ${doc.slug}`,
      `memory_type: ${doc.memoryType}`,
      `updated_at: ${doc.updatedAt.toISOString()}`,
      "",
      doc.mainText
    ].join("\n")).join("\n\n---\n\n");
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  runMemoryDocsShowCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run memory-docs:show -- [--type=current_working]");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
