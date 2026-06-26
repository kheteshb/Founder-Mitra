import { createDatabasePool } from "../../db/client";
import { listMessagesForConversation } from "../../db/repositories/conversations";
import { loadConfig } from "../../config/env";

export interface MemoryVerifyOptions {
  conversationId?: string;
}

export function parseMemoryVerifyArgs(args: string[]): MemoryVerifyOptions {
  const options: MemoryVerifyOptions = {};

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

export async function runMemoryVerifyCli(args: string[]): Promise<string> {
  const options = parseMemoryVerifyArgs(args);

  if (!options.conversationId) {
    throw new Error("--conversation-id is required.");
  }

  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const messages = await listMessagesForConversation(db, options.conversationId);
    const messageIds = messages.map((message) => message.id);
    const memories = await db.query<{
      id: string;
      memory_type: string;
      title: string;
      status: string;
      metadata_json: Record<string, unknown>;
      created_at: Date;
    }>(
      `
        select id, memory_type, title, status, metadata_json, created_at
        from user_memory
        where source_conversation_id::text = $1
           or metadata_json->>'source_conversation_id' = $1
        order by created_at desc
      `,
      [options.conversationId]
    );
    const commitments = await db.query<{
      id: string;
      title: string;
      status: string;
      created_from_message_id: string | null;
      metadata_json: Record<string, unknown>;
      created_at: Date;
    }>(
      `
        select id, title, status, created_from_message_id, metadata_json, created_at
        from commitments
        where created_from_message_id = any($1::uuid[])
           or metadata_json->>'source_conversation_id' = $2
        order by created_at desc
      `,
      [messageIds, options.conversationId]
    );
    const decisions = await db.query<{
      id: string;
      title: string;
      status: string;
      created_from_message_id: string | null;
      metadata_json: Record<string, unknown>;
      created_at: Date;
    }>(
      `
        select id, title, status, created_from_message_id, metadata_json, created_at
        from decisions
        where created_from_message_id = any($1::uuid[])
           or metadata_json->>'source_conversation_id' = $2
        order by created_at desc
      `,
      [messageIds, options.conversationId]
    );
    const assistantMemorySummaries = messages
      .filter((message) => message.role === "assistant" && message.metadataJson.memory_writeback)
      .map((message) => ({
        message_id: message.id,
        memory_writeback: message.metadataJson.memory_writeback
      }));

    return [
      "Memory writeback verification",
      `conversation_id: ${options.conversationId}`,
      "",
      "Conversation messages:",
      ...messages.map((message) => `- ${message.role} ${message.id}: ${preview(message.content)}`),
      "",
      "Assistant memory writeback metadata:",
      assistantMemorySummaries.length > 0 ? JSON.stringify(assistantMemorySummaries, null, 2) : "- none",
      "",
      `Memories created/updated from this conversation: ${memories.rows.length}`,
      ...memories.rows.map((memory) => `- ${memory.memory_type} | ${memory.title} | status=${memory.status} | id=${memory.id}`),
      "",
      `Commitments from this conversation: ${commitments.rows.length}`,
      ...commitments.rows.map((commitment) => `- ${commitment.title} | status=${commitment.status} | id=${commitment.id}`),
      "",
      `Decisions from this conversation: ${decisions.rows.length}`,
      ...decisions.rows.map((decision) => `- ${decision.title} | status=${decision.status} | id=${decision.id}`)
    ].join("\n");
  } finally {
    await db.end();
  }
}

function preview(value: string): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, 180);
}

if (require.main === module) {
  runMemoryVerifyCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run memory:verify -- --conversation-id=<uuid>");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
