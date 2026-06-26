import { createDatabasePool } from "../../db/client";
import { listLatestConversations } from "../../db/repositories/conversations";
import { loadConfig } from "../../config/env";

export async function runChatLatestCli(): Promise<string> {
  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const conversations = await listLatestConversations(db, 5);
    const lines = ["Latest conversations"];

    for (const conversation of conversations) {
      lines.push(
        `- ${conversation.id}`,
        `  title: ${conversation.title ?? "(untitled)"}`,
        `  created_at: ${conversation.createdAt.toISOString()}`,
        `  updated_at: ${conversation.updatedAt.toISOString()}`,
        `  message_count: ${conversation.messageCount}`,
        `  last_message: ${preview(conversation.lastMessagePreview ?? "")}`
      );
    }

    if (conversations.length === 0) {
      lines.push("- none");
    }

    return lines.join("\n");
  } finally {
    await db.end();
  }
}

function preview(value: string): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, 160) || "(none)";
}

if (require.main === module) {
  runChatLatestCli()
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
