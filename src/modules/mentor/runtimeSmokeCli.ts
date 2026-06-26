import { createDatabasePool } from "../../db/client";
import { getConversation, listMessagesForConversation } from "../../db/repositories/conversations";
import { loadConfig } from "../../config/env";
import { createModelProvider, type EmbedTextInput, type EmbedTextOutput, type GenerateStructuredInput, type GenerateTextInput, type GenerateTextOutput, type ModelProvider } from "../models";
import { MentorRuntimeService } from "./mentorRuntimeService";

const SMOKE_MESSAGE = "I’ll finish the investor narrative tonight. I keep changing Cosmic Q positioning. What should I do?";

export interface RuntimeSmokeOptions {
  noModel: boolean;
}

export function parseRuntimeSmokeArgs(args: string[]): RuntimeSmokeOptions {
  const options: RuntimeSmokeOptions = { noModel: false };

  for (const arg of args) {
    if (arg === "--no-model") {
      options.noModel = true;
      continue;
    }

    throw new Error(`Unknown argument "${arg}".`);
  }

  return options;
}

export async function runRuntimeSmokeCli(args: string[]): Promise<string> {
  const options = parseRuntimeSmokeArgs(args);
  const config = loadConfig({ requireServices: ["database"] });
  const db = createDatabasePool(config.databaseUrl);
  const modelProvider = options.noModel ? new SmokeModelProvider() : createModelProvider();
  const service = new MentorRuntimeService({
    db,
    modelProvider
  });

  try {
    const result = await service.handleUserMessage({
      message: SMOKE_MESSAGE,
      debug: true,
      runCritic: true,
      memoryWriteback: true
    });
    const conversation = await getConversation(db, result.conversation_id);
    const messages = await listMessagesForConversation(db, result.conversation_id);
    const assistant = messages.find((message) => message.id === result.assistant_message_id);
    const debugInfo = result.debug_info as {
      runtime_trace?: unknown;
      memory_writeback?: { status?: string; report?: { createdCount?: number; commitmentsCreatedCount?: number } };
      memory_document_writeback?: { status?: string; report?: { memoryTypesUpdated?: string[]; updatedDocumentIds?: string[] } };
      critic?: { status?: string };
    } | undefined;
    const passed = Boolean(
      conversation &&
      messages.some((message) => message.id === result.message_id && message.role === "user") &&
      assistant &&
      result.context_summary.foundational_persona_files.length > 0
    );

    return [
      "Runtime smoke test",
      `mode: ${options.noModel ? "no-model" : "real-model"}`,
      `passed: ${passed ? "yes" : "no"}`,
      `conversation_id: ${result.conversation_id}`,
      `user_message_id: ${result.message_id}`,
      `assistant_message_id: ${result.assistant_message_id}`,
      `messages_saved: ${messages.length}`,
      `foundational_persona_count: ${result.context_summary.foundational_persona_files.length}`,
      `critic_status: ${debugInfo?.critic?.status ?? "unknown"}`,
      `memory_document_writeback_status: ${debugInfo?.memory_document_writeback?.status ?? "unknown"}`,
      `memory_documents_updated: ${debugInfo?.memory_document_writeback?.report?.memoryTypesUpdated?.join(", ") || "none"}`,
      `memory_writeback_status: ${debugInfo?.memory_writeback?.status ?? "unknown"}`,
      `memory_created_count: ${debugInfo?.memory_writeback?.report?.createdCount ?? 0}`,
      `commitments_created_count: ${debugInfo?.memory_writeback?.report?.commitmentsCreatedCount ?? 0}`,
      "",
      "Runtime trace:",
      JSON.stringify(debugInfo?.runtime_trace ?? [], null, 2),
      "",
      "Assistant response preview:",
      result.response.slice(0, 600)
    ].join("\n");
  } finally {
    await db.end();
  }
}

class SmokeModelProvider implements ModelProvider {
  public readonly name = "smoke";

  public async generateText(_input: GenerateTextInput): Promise<GenerateTextOutput> {
    return {
      text: "Stop changing the positioning in your head. Pick one wedge for 48 hours: founders who need a sharper investor narrative. Tonight, finish the narrative and send it to one real person for feedback."
    };
  }

  public async generateStructured<T>(input: GenerateStructuredInput): Promise<{ data: T; rawText: string }> {
    const runtime = input.metadata?.runtime;
    const component = input.metadata?.component;
    const data = runtime === "sama_mentor_critic"
      ? {
          pass: true,
          issues: [],
          suggested_revision: null,
          scores: {
            persona_consistency: 8,
            specificity: 8,
            usefulness: 8,
            actionability: 8,
            concision: 8,
            grounding: 8
          },
          reason: "Smoke response is direct and actionable."
        }
      : component === "memory_document_update"
      ? {
          status: "updated",
          updates: [
            {
              memory_type: "current_working",
              should_update: true,
              updated_markdown: [
                "# Current Working Memory",
                "",
                "## Current Priority",
                "- Finish the investor narrative tonight.",
                "",
                "## Current Bottleneck",
                "- Cosmic Q positioning is changing too often.",
                "",
                "## Active Problems",
                "- Pick one wedge for 48 hours before changing positioning again.",
                "",
                "## Recent Sama Advice",
                "- Stop changing the positioning in your head; send the narrative to one real person for feedback.",
                "",
                "## Active Commitments",
                "- Finish the investor narrative tonight.",
                "",
                "## Execution Status",
                "",
                "## What Is Working",
                "",
                "## What Is Not Working",
                "- Positioning is still being resolved internally instead of against external feedback.",
                "",
                "## Open Loops",
                "- Which founder wedge has the strongest pain?",
                "",
                "## Next Actions",
                "- Send the investor narrative to one real person for feedback.",
                "",
                "## Last Updated"
              ].join("\n"),
              change_summary: "Captured active investor narrative commitment and positioning bottleneck.",
              confidence_score: 0.9
            },
            {
              memory_type: "founder_persona",
              should_update: true,
              updated_markdown: [
                "# Founder Persona Memory",
                "",
                "## Core Founder Traits",
                "",
                "## Beliefs and Worldview",
                "",
                "## Ambition Pattern",
                "",
                "## Execution Pattern",
                "",
                "## Strategic Judgment",
                "",
                "## Storytelling and Fundraising",
                "- Current work includes sharpening the investor narrative.",
                "",
                "## Ruthlessness and Speed",
                "",
                "## Strengths",
                "",
                "## Weaknesses and Blindspots",
                "- Tends to change Cosmic Q positioning too often before forcing market feedback.",
                "",
                "## Repeated Patterns",
                "- Positioning drift is a pattern to watch during strategy and fundraising conversations.",
                "",
                "## Open Questions",
                "",
                "## Last Updated"
              ].join("\n"),
              change_summary: "Captured positioning drift as a founder pattern.",
              confidence_score: 0.75
            }
          ],
          global_summary: "Updated working memory and founder persona from runtime smoke exchange."
        }
      : {
          candidates: [
            {
              memory_type: "commitment",
              title: "Finish investor narrative tonight",
              content: "Founder committed to finishing the investor narrative tonight.",
              importance_score: 8,
              confidence_score: 0.9,
              status: "active",
              should_store: true,
              reason: "Explicit founder commitment.",
              suggested_action: "create"
            },
            {
              memory_type: "blindspot",
              title: "Changing Cosmic Q positioning too often",
              content: "Founder reports repeatedly changing Cosmic Q positioning.",
              importance_score: 7,
              confidence_score: 0.8,
              status: "active",
              should_store: true,
              reason: "Useful pattern for future coaching.",
              suggested_action: "create"
            }
          ]
        };

    return {
      data: data as T,
      rawText: JSON.stringify(data)
    };
  }

  public async embedText(_input: EmbedTextInput): Promise<EmbedTextOutput> {
    return {
      embedding: [0.1],
      model: "smoke"
    };
  }
}

if (require.main === module) {
  runRuntimeSmokeCli(process.argv.slice(2))
    .then((output) => console.log(output))
    .catch((error: unknown) => {
      console.log("Usage: npm run runtime:smoke -- [--no-model]");
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
