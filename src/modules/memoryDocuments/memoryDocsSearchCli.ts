import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import type { MemoryDocument } from "./memoryDocumentTypes";
import { DEFAULT_MEMORY_OWNER_ID } from "./memoryDocumentTemplates";
import { MemoryDocumentService } from "./memoryDocumentService";

export interface MemoryDocsSearchOptions {
  query: string;
  ownerId?: string;
}

export interface MemoryDocsSearchMatch {
  title: string;
  slug: string;
  memoryType: string;
  lineNumber: number;
  preview: string;
}

export function parseMemoryDocsSearchArgs(args: string[]): MemoryDocsSearchOptions {
  const options: Partial<MemoryDocsSearchOptions> = {};

  for (const arg of args) {
    const [key, value] = arg.split("=", 2);

    if (key === "--query" && value) {
      options.query = value;
      continue;
    }

    if ((key === "--owner-id" || key === "--owner_id") && value) {
      options.ownerId = value;
      continue;
    }

    throw new Error(`Unknown or invalid argument "${arg}".`);
  }

  if (!options.query?.trim()) {
    throw new Error("--query is required.");
  }

  return {
    query: options.query.trim(),
    ownerId: options.ownerId
  };
}

export function searchMemoryDocuments(
  documents: Pick<MemoryDocument, "title" | "slug" | "memoryType" | "mainText">[],
  query: string
): MemoryDocsSearchMatch[] {
  const needle = query.toLowerCase();
  const matches: MemoryDocsSearchMatch[] = [];

  for (const document of documents) {
    const lines = document.mainText.split("\n");

    lines.forEach((line, index) => {
      if (!line.toLowerCase().includes(needle)) {
        return;
      }

      matches.push({
        title: document.title,
        slug: document.slug,
        memoryType: document.memoryType,
        lineNumber: index + 1,
        preview: line.trim().slice(0, 240)
      });
    });
  }

  return matches;
}

export async function runMemoryDocsSearchCli(args: string[]): Promise<string> {
  const options = parseMemoryDocsSearchArgs(args);
  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const service = new MemoryDocumentService({ db });
    const ownerId = options.ownerId ?? DEFAULT_MEMORY_OWNER_ID;
    const documents = await service.getAllActiveMemoryDocuments(ownerId);
    const matches = searchMemoryDocuments(documents, options.query);

    return [
      "Memory document search",
      `query: ${options.query}`,
      `owner_id: ${ownerId}`,
      `documents_searched: ${documents.length}`,
      `matches: ${matches.length}`,
      "",
      matches.map((match) => [
        `- ${match.title}`,
        `  slug: ${match.slug}`,
        `  memory_type: ${match.memoryType}`,
        `  line: ${match.lineNumber}`,
        `  preview: ${match.preview}`
      ].join("\n")).join("\n\n") || "No matches."
    ].join("\n");
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  runMemoryDocsSearchCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run memory-docs:search -- --query=\"Zendesk\"");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
