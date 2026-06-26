import { createDatabasePool } from "../../db/client";
import { getConversation, listMessagesForConversation } from "../../db/repositories/conversations";
import { loadConfig } from "../../config/env";

export interface ChatVerifyOptions {
  conversationId?: string;
}

export function parseChatVerifyArgs(args: string[]): ChatVerifyOptions {
  const options: ChatVerifyOptions = {};

  for (const arg of args) {
    const [key, value] = arg.split("=", 2);

    if ((key === "--conversation-id" || key === "--conversation_id") && value) {
      options.conversationId = value;
      continue;
    }

    throw new Error(`Unknown or invalid argument "${arg}".`);
  }

  return options;
}

export async function runChatVerifyCli(args: string[]): Promise<string> {
  const options = parseChatVerifyArgs(args);

  if (!options.conversationId) {
    throw new Error("--conversation-id is required.");
  }

  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const conversation = await getConversation(db, options.conversationId);
    const lines = [
      "Conversation verification",
      `conversation_exists: ${conversation ? "yes" : "no"}`
    ];

    if (!conversation) {
      return lines.join("\n");
    }

    const messages = await listMessagesForConversation(db, conversation.id);
    lines.push(
      `id: ${conversation.id}`,
      `title: ${conversation.title ?? "(untitled)"}`,
      `created_at: ${conversation.createdAt.toISOString()}`,
      `updated_at: ${conversation.updatedAt.toISOString()}`,
      `message_count: ${messages.length}`,
      "",
      "Messages:"
    );

    for (const message of messages) {
      lines.push(
        `- ${message.role} | ${message.createdAt.toISOString()} | id=${message.id}`,
        `  preview: ${preview(message.content)}`,
        `  metadata: ${summarizeMetadata(message.metadataJson)}`
      );
    }

    return lines.join("\n");
  } finally {
    await db.end();
  }
}

function summarizeMetadata(metadata: Record<string, unknown>): string {
  const keys = Object.keys(metadata);

  if (keys.length === 0) {
    return "{}";
  }

  return JSON.stringify(Object.fromEntries(keys.map((key) => [key, metadata[key]]))).slice(0, 500);
}

function preview(value: string): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, 220);
}

if (require.main === module) {
  runChatVerifyCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run chat:verify -- --conversation-id=<uuid>");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
