import { createDatabasePool } from "../../db/client";
import { listMessagesForConversation } from "../../db/repositories/conversations";
import { loadConfig } from "../../config/env";
import { createModelProvider, type ModelProvider } from "../models";
import { MemoryDocumentUpdateService } from "./memoryDocumentUpdateService";
import type { ProcessMemoryDocumentUpdateInput } from "./memoryDocumentTypes";

export interface MemoryDocsUpdateTestOptions {
  conversationId?: string;
  noModel?: boolean;
}

export function parseMemoryDocsUpdateTestArgs(args: string[]): MemoryDocsUpdateTestOptions {
  const options: MemoryDocsUpdateTestOptions = {};

  for (const arg of args) {
    const [key, value] = arg.split("=", 2);

    if ((key === "--conversation-id" || key === "--conversation_id") && value) {
      options.conversationId = value;
      continue;
    }

    if (arg === "--no-model") {
      options.noModel = true;
      continue;
    }

    throw new Error(`Unknown or invalid argument "${arg}".`);
  }

  return options;
}

export async function runMemoryDocsUpdateTestCli(args: string[]): Promise<string> {
  const options = parseMemoryDocsUpdateTestArgs(args);

  if (!options.conversationId) {
    throw new Error("--conversation-id is required.");
  }

  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const messages = await listMessagesForConversation(db, options.conversationId);
    const service = new MemoryDocumentUpdateService({
      db,
      modelProvider: options.noModel ? new NoModelMemoryDocumentProvider() : createModelProvider()
    });
    const result = await service.processConversationForMemoryDocuments({
      conversationId: options.conversationId,
      latestMessages: messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        created_at: message.createdAt
      })),
      sourceMessageIds: messages.map((message) => message.id),
      apply: true
    } satisfies ProcessMemoryDocumentUpdateInput);

    return [
      "Memory document update test",
      `conversation_id: ${options.conversationId}`,
      `status: ${result.status}`,
      `summary: ${result.globalSummary}`,
      `considered: ${result.memoryTypesConsidered.join(", ")}`,
      `updated: ${result.memoryTypesUpdated.join(", ") || "none"}`,
      `updated_document_ids: ${result.updatedDocumentIds.join(", ") || "none"}`,
      `version_ids: ${result.versionIds.join(", ") || "none"}`,
      result.errorMessage ? `error: ${result.errorMessage}` : undefined
    ].filter(Boolean).join("\n");
  } finally {
    await db.end();
  }
}

class NoModelMemoryDocumentProvider implements ModelProvider {
  public readonly name = "no-model-memory-docs";

  public async generateText(): Promise<{ text: string }> {
    return { text: "" };
  }

  public async generateStructured<T>(): Promise<{ data: T; rawText: string }> {
    const updated = {
      status: "updated",
      updates: [{
        memory_type: "current_working",
        should_update: true,
        updated_markdown: [
          "# Current Working Memory",
          "",
          "## Current Priority",
          "- Verify that memory document writeback is operational.",
          "",
          "## Current Bottleneck",
          "",
          "## Active Problems",
          "",
          "## Recent Sama Advice",
          "- Keep runtime verification explicit and boring.",
          "",
          "## Active Commitments",
          "",
          "## Execution Status",
          "",
          "## What Is Working",
          "- The update-test command can run without a model.",
          "",
          "## What Is Not Working",
          "",
          "## Open Loops",
          "",
          "## Next Actions",
          "- Inspect created versions and logs.",
          "",
          "## Last Updated"
        ].join("\n"),
        change_summary: "No-model update-test wrote a current working verification note.",
        confidence_score: 0.9
      }],
      global_summary: "No-model memory document update test completed."
    };

    return {
      data: updated as T,
      rawText: JSON.stringify(updated)
    };
  }

  public async embedText(): Promise<{ embedding: number[]; model: string }> {
    return { embedding: [], model: "none" };
  }
}

if (require.main === module) {
  runMemoryDocsUpdateTestCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run memory-docs:update-test -- --conversation-id=<uuid> [--no-model]");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
