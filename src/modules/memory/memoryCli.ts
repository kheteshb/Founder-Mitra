import { readFile } from "node:fs/promises";
import type { Pool } from "pg";

import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import { listMessagesForConversation } from "../../db/repositories/conversations";
import type { Queryable } from "../../db/repositories/types";
import type { ModelMessage } from "../models";
import { MemoryExtractionService } from "./memoryExtractionService";
import type { MemoryProcessingReport } from "./memoryExtractionTypes";

export interface MemoryCliOptions {
  conversationId?: string;
  filePath?: string;
  dryRun: boolean;
  apply: boolean;
}

export interface MemoryCliDeps {
  service?: Pick<MemoryExtractionService, "processConversationForMemory">;
  readFile?: (filePath: string) => Promise<string>;
  db?: Queryable;
}

interface ConversationFixture {
  conversation_id?: string;
  messages: ModelMessage[];
}

export async function runMemoryExtractionCli(args: string[], deps: MemoryCliDeps = {}): Promise<string> {
  const options = parseMemoryCliArgs(args);
  const errors = validateMemoryCliOptions(options);

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  const dryRun = !options.apply || options.dryRun;
  let runtimePool: Pool | undefined;

  try {
    if (!deps.db && !deps.service && (options.conversationId || options.apply)) {
      runtimePool = createRuntimeDb();
    }

    const db = deps.db ?? runtimePool;
    const { conversationId, messages } = await loadMessages(options, deps, db);
    const service = deps.service ?? new MemoryExtractionService({ db });
    const report = await service.processConversationForMemory({
      conversationId,
      messages,
      existingRelevantMemories: options.filePath && dryRun ? [] : undefined,
      dryRun,
      apply: options.apply && !dryRun
    });

    return formatMemoryProcessingReport(report);
  } finally {
    await runtimePool?.end();
  }
}

export function parseMemoryCliArgs(args: string[]): MemoryCliOptions {
  const options: MemoryCliOptions = {
    dryRun: false,
    apply: false
  };

  for (const arg of args) {
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--apply") {
      options.apply = true;
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--conversation-id") {
      options.conversationId = value;
      continue;
    }

    if (key === "--file") {
      options.filePath = value;
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateMemoryCliOptions(options: MemoryCliOptions): string[] {
  const errors: string[] = [];

  if (!options.conversationId && !options.filePath) {
    errors.push("--conversation-id or --file is required.");
  }

  if (options.conversationId && options.filePath) {
    errors.push("Use either --conversation-id or --file, not both.");
  }

  return errors;
}

export function formatMemoryProcessingReport(report: MemoryProcessingReport): string {
  const lines = [
    "Memory extraction report",
    `Candidates: ${report.candidatesCount}`,
    `Would create / created: ${report.createdCount}`,
    `Would update / updated: ${report.updatedCount}`,
    `Ignored: ${report.ignoredCount}`,
    `Needs review: ${report.needsReviewCount}`,
    `Commitment rows created: ${report.commitmentsCreatedCount ?? 0}`,
    `Decision rows created: ${report.decisionsCreatedCount ?? 0}`,
    `Created memory IDs: ${report.createdMemoryIds.join(", ") || "none"}`,
    `Updated memory IDs: ${report.updatedMemoryIds.join(", ") || "none"}`
  ];

  if (report.candidates.length > 0) {
    lines.push("", "Candidates:");

    for (const candidate of report.candidates) {
      lines.push(
        `- ${candidate.memoryType} | ${candidate.suggestedAction} | ${candidate.status} | ${candidate.title}: ${candidate.reason}`
      );
    }
  }

  if (report.ignoredReasons.length > 0) {
    lines.push("", "Ignored reasons:");

    for (const reason of report.ignoredReasons) {
      lines.push(`- ${reason}`);
    }
  }

  return lines.join("\n");
}

async function loadMessages(
  options: MemoryCliOptions,
  deps: MemoryCliDeps,
  db?: Queryable
): Promise<{ conversationId?: string; messages: ModelMessage[] }> {
  if (options.filePath) {
    const contents = deps.readFile
      ? await deps.readFile(options.filePath)
      : await readFile(options.filePath, "utf8");
    const fixture = JSON.parse(contents) as ConversationFixture;
    return {
      conversationId: fixture.conversation_id,
      messages: fixture.messages
    };
  }

  if (!options.conversationId) {
    throw new Error("--conversation-id is required.");
  }

  if (!db) {
    throw new Error("Database connection is required for --conversation-id.");
  }

  const messages = await listMessagesForConversation(db, options.conversationId);

  return {
    conversationId: options.conversationId,
    messages: messages.map((message) => ({
      role: message.role as ModelMessage["role"],
      content: message.content
    }))
  };
}

function createRuntimeDb(): Pool {
  const config = loadConfig({ requireServices: ["database"] });
  return createDatabasePool(config.databaseUrl);
}

async function main(): Promise<void> {
  const output = await runMemoryExtractionCli(process.argv.slice(2));
  console.log(output);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
