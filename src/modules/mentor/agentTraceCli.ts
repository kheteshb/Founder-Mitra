import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import { approximateWordCount, ContextEngine, getPersonaMainText } from "../context";
import { createModelProvider } from "../models";
import { MentorPromptBuilder } from "./mentorPromptBuilder";

export interface AgentTraceCliOptions {
  message?: string;
  debug: boolean;
  noModel: boolean;
}

export function parseAgentTraceCliArgs(args: string[]): AgentTraceCliOptions {
  const options: AgentTraceCliOptions = {
    debug: false,
    noModel: false
  };

  for (const arg of args) {
    if (arg === "--debug") {
      options.debug = true;
      continue;
    }

    if (arg === "--no-model") {
      options.noModel = true;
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

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateAgentTraceCliOptions(options: AgentTraceCliOptions): string[] {
  return options.message?.trim() ? [] : ["--message is required."];
}

export async function runAgentTraceCli(args: string[]): Promise<string> {
  const options = parseAgentTraceCliArgs(args);
  const errors = validateAgentTraceCliOptions(options);

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);

  try {
    const contextBundle = await new ContextEngine({ db }).buildContext({
      user_message: options.message ?? "",
      debug: options.debug,
      include_sources: undefined
    });
    const prompt = new MentorPromptBuilder().buildPrompt({
      contextBundle,
      userMessage: options.message ?? ""
    });
    const modelLabels = getConfiguredModelLabels(config);
    const lines = [
      "Sama Mentor agent trace",
      `Message: ${options.message}`,
      `Provider selected: ${config.modelProvider}`,
      `Model: ${modelLabels.model}`,
      `Structured model: ${modelLabels.structuredModel}`,
      `Intent: ${contextBundle.intent.primary_intent}`,
      `Secondary intents: ${contextBundle.intent.secondary_intents.join(", ") || "none"}`,
      `Combined master loaded: ${contextBundle.combined_master_loaded ? "true" : "false"}`,
      `Combined master reason: ${contextBundle.combined_master_reason ?? "none"}`,
      "",
      "Foundational persona files loaded:",
      ...formatPersonaFiles(contextBundle.foundational_persona_files),
      "",
      "Relevant persona files loaded:",
      ...formatPersonaFiles(contextBundle.relevant_persona_files),
      "",
      "Memory documents loaded:",
      ...formatMemoryDocuments(contextBundle.memory_documents ?? []),
      `Current working memory loaded: ${(contextBundle.memory_documents ?? []).some((document) => document.slug === "current_working_memory") ? "true" : "false"}`,
      `Total memory words: ${(contextBundle.memory_documents ?? []).reduce((sum, document) =>
        sum + document.main_text.trim().split(/\s+/u).filter(Boolean).length, 0)}`,
      "",
      "Source excerpts loaded:",
      ...formatSourceExcerpts(contextBundle.relevant_source_chunks),
      "",
      `Final prompt approximate words: ${approximateWordCount(prompt.systemInstruction) + approximateWordCount(prompt.messages)}`,
      `Model call: ${options.noModel ? "skipped (--no-model)" : "executed"}`
    ];

    if (options.debug) {
      lines.push(
        "",
        "Budget report:",
        JSON.stringify(contextBundle.budget_report, null, 2),
        "",
        "Context summary fields:",
        JSON.stringify({
          foundational_persona_count: contextBundle.foundational_persona_files.length,
          relevant_persona_count: contextBundle.relevant_persona_files.length,
          combined_master_loaded: contextBundle.combined_master_loaded,
          combined_master_reason: contextBundle.combined_master_reason ?? null,
          total_persona_words: [
            ...contextBundle.foundational_persona_files,
            ...contextBundle.relevant_persona_files
          ].reduce((sum, file) => sum + getPersonaMainText(file).trim().split(/\s+/u).filter(Boolean).length, 0),
          memory_documents_loaded: (contextBundle.memory_documents ?? []).map((document) => ({
            slug: document.slug,
            title: document.title,
            memory_type: document.memory_type,
            text_length: document.main_text.length
          })),
          total_memory_document_words: (contextBundle.memory_documents ?? []).reduce((sum, document) =>
            sum + document.main_text.trim().split(/\s+/u).filter(Boolean).length, 0),
          source_excerpt_count: contextBundle.relevant_source_chunks.length,
          debug_info: contextBundle.debug_info
        }, null, 2)
      );
    }

    if (!options.noModel) {
      const modelOutput = await createModelProvider().generateText({
        systemInstruction: prompt.systemInstruction,
        messages: prompt.messages,
        temperature: 0.35,
        maxOutputTokens: 500,
        metadata: {
          runtime: "sama_agent_trace",
          intent: contextBundle.intent.primary_intent
        }
      });
      lines.push("", "Model response preview:", modelOutput.text.slice(0, 1000));
    }

    return lines.join("\n");
  } finally {
    await db.end();
  }
}

function formatPersonaFiles(files: Array<{ title: string; slug: string; category: string; main_text?: string; content_markdown?: string; truncated?: boolean }>): string[] {
  if (files.length === 0) {
    return ["- none"];
  }

  return files.map((file) =>
    `- ${file.title} | slug=${file.slug} | category=${file.category} | text_length=${getPersonaMainText(file).length}${file.truncated ? " | truncated=yes" : ""}`
  );
}

function formatMemoryDocuments(files: Array<{ title: string; slug: string; memory_type: string; main_text: string; truncated?: boolean }>): string[] {
  if (files.length === 0) {
    return ["- none"];
  }

  return files.map((file) =>
    `- ${file.title} | slug=${file.slug} | type=${file.memory_type} | text_length=${file.main_text.length}${file.truncated ? " | truncated=yes" : ""}`
  );
}

function formatSourceExcerpts(chunks: Array<{ source_title: string; source_type?: string | null; text: string; truncated?: boolean }>): string[] {
  if (chunks.length === 0) {
    return ["- none"];
  }

  return chunks.map((chunk) =>
    `- ${chunk.source_title} | type=${chunk.source_type ?? "unknown"} | excerpt_length=${chunk.text.length}${chunk.truncated ? " | truncated=yes" : ""}\n  preview: ${chunk.text.slice(0, 200)}`
  );
}

function getConfiguredModelLabels(config: ReturnType<typeof loadConfig>): { model: string; structuredModel: string } {
  const provider = config.modelProvider.toLowerCase();

  if (provider === "anthropic") {
    return {
      model: config.anthropicModel ?? "claude-sonnet-4-6",
      structuredModel: config.anthropicStructuredModel ?? config.anthropicModel ?? "claude-sonnet-4-6"
    };
  }

  if (provider === "openai") {
    return {
      model: config.openaiModel ?? "gpt-5",
      structuredModel: config.openaiStructuredModel ?? config.openaiModel ?? "gpt-5"
    };
  }

  return {
    model: config.geminiModel ?? "unknown",
    structuredModel: config.geminiModel ?? "unknown"
  };
}

async function main(): Promise<void> {
  try {
    console.log(await runAgentTraceCli(process.argv.slice(2)));
  } catch (error) {
    console.log("Usage: npm run agent:trace -- --message=\"Should I raise now?\" [--debug] [--no-model]");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
