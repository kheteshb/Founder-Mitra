import { buildContextWithDatabase } from "./contextEngine";
import type { BuildContextInput, ContextBundle } from "./contextTypes";

export interface ContextCliOptions {
  message?: string;
  conversationId?: string;
  debug: boolean;
  includeSources: boolean;
}

export function parseContextCliArgs(args: string[]): ContextCliOptions {
  const options: ContextCliOptions = {
    debug: false,
    includeSources: false
  };

  for (const arg of args) {
    if (arg === "--debug") {
      options.debug = true;
      continue;
    }

    if (arg === "--include-sources") {
      options.includeSources = true;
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

    if (key === "--conversation-id") {
      options.conversationId = value;
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateContextCliOptions(options: ContextCliOptions): string[] {
  return options.message?.trim() ? [] : ["--message is required."];
}

export function contextCliOptionsToInput(options: ContextCliOptions): BuildContextInput {
  if (!options.message) {
    throw new Error("--message is required.");
  }

  return {
    user_message: options.message,
    conversation_id: options.conversationId,
    debug: options.debug,
    include_sources: options.includeSources
  };
}

export function formatContextBundleForCli(bundle: ContextBundle, debug = false): string {
  const lines = [
    "Context bundle report",
    `Intent: ${bundle.intent.primary_intent}`,
    `Secondary intents: ${bundle.intent.secondary_intents.join(", ") || "none"}`,
    `Persona files: ${[
      ...bundle.foundational_persona_files.map((file) => file.slug),
      ...bundle.relevant_persona_files.map((file) => file.slug)
    ].join(", ") || "none"}`,
    `Memories: ${bundle.relevant_user_memories.length}`,
    `Cosmic Q memories: ${bundle.cosmicq_context.length}`,
    `Commitments: ${bundle.active_commitments.length}`,
    `Recent decisions: ${bundle.recent_decisions.length}`,
    `Recent messages: ${bundle.recent_conversation_messages.length}`,
    `Source excerpts: ${bundle.relevant_source_chunks.length}`,
    `Budget words: ${bundle.budget_report.total_words}/${bundle.budget_report.max_words}`
  ];

  if (debug) {
    lines.push("", "Full ContextBundle:", JSON.stringify(bundle, null, 2));
  } else {
    lines.push("", "Budget report:");

    for (const section of bundle.budget_report.sections) {
      lines.push(
        `- ${section.section}: ${section.item_count} items, ${section.approximate_words} words, truncated=${section.truncated}, dropped=${section.dropped_item_count}`
      );
    }
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  const options = parseContextCliArgs(process.argv.slice(2));
  const errors = validateContextCliOptions(options);

  if (errors.length > 0) {
    console.log("Usage: npm run context:build -- --message=\"Should I raise now?\" [--conversation-id=<uuid>] [--debug] [--include-sources]");
    console.error(errors.join("\n"));
    process.exitCode = 1;
    return;
  }

  const bundle = await buildContextWithDatabase(contextCliOptionsToInput(options));
  console.log(formatContextBundleForCli(bundle, options.debug));
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
