import { createDatabasePool } from "../../db/client";
import { loadConfig } from "../../config/env";
import { DEFAULT_MEMORY_OWNER_ID } from "./memoryDocumentTemplates";
import { MemoryDocumentService } from "./memoryDocumentService";

export interface MemoryDocsVerifyOptions {
  ownerId?: string;
  conversationId?: string;
}

export function parseMemoryDocsVerifyArgs(args: string[]): MemoryDocsVerifyOptions {
  const options: MemoryDocsVerifyOptions = {};

  for (const arg of args) {
    const [key, value] = arg.split("=", 2);

    if ((key === "--owner-id" || key === "--owner_id") && value) {
      options.ownerId = value;
      continue;
    }

    if ((key === "--conversation-id" || key === "--conversation_id") && value) {
      options.conversationId = value;
      continue;
    }

    throw new Error(`Unknown or invalid argument "${arg}".`);
  }

  return options;
}

export async function runMemoryDocsVerifyCli(args: string[]): Promise<string> {
  const options = parseMemoryDocsVerifyArgs(args);
  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const ownerId = options.ownerId ?? DEFAULT_MEMORY_OWNER_ID;
    const service = new MemoryDocumentService({ db });
    const verification = await service.verifyMemoryDocuments(ownerId);
    const lines = [
      "Memory documents verification",
      `owner_id: ${ownerId}`,
      `ready: ${verification.ready ? "yes" : "no"}`,
      `missing_count: ${verification.missingCount}`,
      "",
      "Documents:",
      ...verification.documents.map((document) => [
        `- ${document.exists ? "ok" : "missing"} ${document.slug}`,
        `  type: ${document.memoryType}`,
        `  title: ${document.title}`,
        `  text_length: ${document.textLength}`,
        `  version_count: ${document.versionCount}`,
        `  updated_at: ${document.updatedAt ?? "n/a"}`,
        `  missing_sections: ${document.missingSections.length > 0 ? document.missingSections.join(", ") : "none"}`
      ].join("\n"))
    ];

    if (options.conversationId) {
      const logs = await service.listUpdateLogsForConversation(options.conversationId);
      const allDocs = await service.getAllActiveMemoryDocuments(ownerId);
      const versions = (await Promise.all(allDocs.map(async (document) =>
        (await service.listVersions(document.id))
          .filter((version) => version.sourceConversationId === options.conversationId)
          .map((version) => ({ document, version }))
      ))).flat();
      lines.push(
        "",
        `Update logs for conversation ${options.conversationId}: ${logs.length}`,
        ...logs.map((log) => `- ${log.status} | updated=${log.memoryTypesUpdated.join(",") || "none"} | ${log.updateSummary ?? ""}`),
        "",
        `Versions from conversation ${options.conversationId}: ${versions.length}`,
        ...versions.map(({ document, version }) =>
          `- ${document.slug} | version=${version.versionNumber} | ${version.changeSummary ?? ""}`
        )
      );
    }

    return lines.join("\n");
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  runMemoryDocsVerifyCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run memory-docs:verify -- [--conversation-id=<uuid>]");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
