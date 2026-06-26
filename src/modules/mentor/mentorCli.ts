import { createDefaultMentorRuntime } from "./mentorRuntimeService";
import type { MentorRuntime } from "./mentorTypes";

export interface MentorCliOptions {
  conversationId?: string;
  message?: string;
  debug: boolean;
  runCritic: boolean;
  memoryWriteback: boolean;
  showPrompt: boolean;
}

export interface RunMentorCliOptions {
  service?: MentorRuntime;
}

export function parseMentorCliArgs(args: string[]): MentorCliOptions {
  const options: MentorCliOptions = {
    debug: false,
    runCritic: true,
    memoryWriteback: true,
    showPrompt: false
  };

  for (const arg of args) {
    if (arg === "--debug") {
      options.debug = true;
      continue;
    }

    if (arg === "--no-critic") {
      options.runCritic = false;
      continue;
    }

    if (arg === "--no-memory-writeback") {
      options.memoryWriteback = false;
      continue;
    }

    if (arg === "--show-prompt") {
      options.showPrompt = true;
      options.debug = true;
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--message") {
      options.message = value;
      continue;
    }

    if (key === "--conversation-id" || key === "--conversation_id") {
      options.conversationId = value;
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateMentorCliOptions(options: MentorCliOptions): string[] {
  return options.message?.trim() ? [] : ["--message is required."];
}

export async function runMentorCli(args: string[], options: RunMentorCliOptions = {}): Promise<string> {
  const cliOptions = parseMentorCliArgs(args);
  const errors = validateMentorCliOptions(cliOptions);

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  const service = options.service ?? createDefaultMentorRuntime();
  const result = await service.handleUserMessage({
    conversation_id: cliOptions.conversationId,
    message: cliOptions.message ?? "",
    debug: cliOptions.debug,
    runCritic: cliOptions.runCritic,
    memoryWriteback: cliOptions.memoryWriteback,
    showPrompt: cliOptions.showPrompt
  });

  return formatMentorCliResponse(result, cliOptions.debug);
}

export function formatMentorCliResponse(
  result: Awaited<ReturnType<MentorRuntime["handleUserMessage"]>>,
  debug = false
): string {
  const lines = [
    `Intent: ${result.intent.primary_intent}`,
    `Conversation: ${result.conversation_id}`,
    `User message ID: ${result.message_id}`,
    `Assistant message ID: ${result.assistant_message_id}`,
    "",
    result.response
  ];

  if (debug) {
    const debugInfo = result.debug_info as {
      runtime_trace?: unknown;
      critic?: { status?: string };
      memory_writeback?: { status?: string; report?: { createdCount?: number; updatedCount?: number; ignoredCount?: number; candidatesCount?: number } };
      memory_document_writeback?: {
        status?: string;
        report?: {
          memoryTypesUpdated?: string[];
          globalSummary?: string;
          updatedDocumentIds?: string[];
        };
      };
    } | undefined;
    const documentWriteback = debugInfo?.memory_document_writeback;
    lines.push(
      "",
      `Critic status: ${debugInfo?.critic?.status ?? "unknown"}`,
      `Memory document writeback status: ${documentWriteback?.status ?? debugInfo?.memory_writeback?.status ?? "unknown"}`,
      `Memory docs updated: ${documentWriteback?.report?.memoryTypesUpdated?.join(", ") || "none"}`,
      `Memory update summary: ${documentWriteback?.report?.globalSummary ?? "n/a"}`,
      `Memory counts: candidates=${debugInfo?.memory_writeback?.report?.candidatesCount ?? 0}, created=${debugInfo?.memory_writeback?.report?.createdCount ?? 0}, updated=${debugInfo?.memory_writeback?.report?.updatedCount ?? 0}, ignored=${debugInfo?.memory_writeback?.report?.ignoredCount ?? 0}`,
      "",
      "Context summary:",
      JSON.stringify(result.context_summary, null, 2),
      "",
      "Runtime trace:",
      JSON.stringify(debugInfo?.runtime_trace ?? [], null, 2),
      "",
      "Debug info:",
      JSON.stringify(result.debug_info ?? {}, null, 2)
    );
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  try {
    const output = await runMentorCli(process.argv.slice(2));
    console.log(output);
  } catch (error) {
    console.log("Usage: npm run mentor:chat -- --message=\"Should I raise now?\" [--conversation-id=<uuid>] [--debug] [--show-prompt] [--no-critic] [--no-memory-writeback]");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
