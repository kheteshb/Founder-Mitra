import { createDefaultProactiveEngine } from "./proactiveEngineService";
import type { GenerateProactiveMessageOutput } from "./proactiveTypes";
import { isProactiveEventType, type ProactiveEventType } from "./proactiveEventTypes";

export interface ProactiveCliOptions {
  eventType?: string;
  conversationId?: string;
  dryRun: boolean;
  debug: boolean;
}

export interface RunProactiveCliOptions {
  service?: {
    generateProactiveMessage(input: {
      event_type: ProactiveEventType;
      conversation_id?: string;
      dryRun?: boolean;
      debug?: boolean;
    }): Promise<GenerateProactiveMessageOutput>;
  };
}

export function parseProactiveCliArgs(args: string[]): ProactiveCliOptions {
  const options: ProactiveCliOptions = {
    dryRun: false,
    debug: false
  };

  for (const arg of args) {
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--debug") {
      options.debug = true;
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--type") {
      options.eventType = value;
      continue;
    }

    if (key === "--conversation-id") {
      options.conversationId = value;
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateProactiveCliOptions(options: ProactiveCliOptions): string[] {
  const errors: string[] = [];

  if (!options.eventType) {
    errors.push("--type is required.");
  } else if (!isProactiveEventType(options.eventType)) {
    errors.push(`Unsupported --type "${options.eventType}".`);
  }

  return errors;
}

export async function runProactiveCli(args: string[], options: RunProactiveCliOptions = {}): Promise<string> {
  const cliOptions = parseProactiveCliArgs(args);
  const errors = validateProactiveCliOptions(cliOptions);

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  const eventType = cliOptions.eventType as ProactiveEventType;
  const service = options.service ?? createDefaultProactiveEngine();
  const result = await service.generateProactiveMessage({
    event_type: eventType,
    conversation_id: cliOptions.conversationId,
    dryRun: cliOptions.dryRun,
    debug: cliOptions.debug
  });

  return formatProactiveCliOutput(result, cliOptions.debug);
}

export function formatProactiveCliOutput(result: GenerateProactiveMessageOutput, debug = false): string {
  const lines = [
    `Event type: ${result.event_type}`,
    `Dry run: ${result.dryRun}`,
    `Conversation: ${result.conversation_id ?? "not saved"}`,
    `Assistant message: ${result.assistant_message_id ?? "not saved"}`,
    "",
    result.message,
    "",
    "Context summary:",
    JSON.stringify(result.context_summary, null, 2)
  ];

  if (debug) {
    lines.push("", "Debug info:", JSON.stringify(result.debug_info ?? {}, null, 2));
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  try {
    const output = await runProactiveCli(process.argv.slice(2));
    console.log(output);
  } catch (error) {
    console.log("Usage: npm run proactive -- --type=morning_checkin [--conversation-id=<uuid>] [--dry-run] [--debug]");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
