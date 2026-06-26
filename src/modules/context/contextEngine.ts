import { createDatabasePool } from "../../db/client";
import type { Queryable } from "../../db/repositories/types";
import { loadConfig } from "../../config/env";
import { ContextBudgetManager } from "./contextBudget";
import type { BuildContextInput, ContextBundle } from "./contextTypes";
import { ConversationContextSelector } from "./conversationContextSelector";
import { IntentClassifier } from "./intentClassifier";
import type { Intent } from "./intentTypes";
import { MemoryContextSelector } from "./memoryContextSelector";
import { PersonaContextSelector } from "./personaContextSelector";
import { SourceContextSelector } from "./sourceContextSelector";

export const CORE_SYSTEM_IDENTITY = [
  "You are Sama Mentor.",
  "You are a direct, high-agency founder mentor.",
  "You use Sam Altman-inspired public thinking/persona files as guidance.",
  "You adapt to the founder's real context.",
  "You are concise, specific, challenging, and action-oriented.",
  "You do not give generic motivation.",
  "You push the founder toward clarity, speed, ambition, and execution."
].join(" ");

export interface ContextEngineOptions {
  db?: Queryable;
  intentClassifier?: Pick<IntentClassifier, "classify">;
  personaSelector?: Pick<PersonaContextSelector, "selectPersonaFiles">;
  memorySelector?: Pick<MemoryContextSelector, "selectMemory">;
  conversationSelector?: Pick<ConversationContextSelector, "selectRecentMessages">;
  sourceSelector?: Pick<SourceContextSelector, "selectSourceChunks">;
  budgetManager?: ContextBudgetManager;
}

export class ContextEngine {
  private readonly db?: Queryable;

  private readonly intentClassifier: Pick<IntentClassifier, "classify">;

  private readonly personaSelector?: Pick<PersonaContextSelector, "selectPersonaFiles">;

  private readonly memorySelector?: Pick<MemoryContextSelector, "selectMemory">;

  private readonly conversationSelector?: Pick<ConversationContextSelector, "selectRecentMessages">;

  private readonly sourceSelector?: Pick<SourceContextSelector, "selectSourceChunks">;

  private readonly budgetManager: ContextBudgetManager;

  public constructor(options: ContextEngineOptions = {}) {
    this.db = options.db;
    this.intentClassifier = options.intentClassifier ?? new IntentClassifier();
    this.personaSelector = options.personaSelector;
    this.memorySelector = options.memorySelector;
    this.conversationSelector = options.conversationSelector;
    this.sourceSelector = options.sourceSelector;
    this.budgetManager = options.budgetManager ?? new ContextBudgetManager();
  }

  public async buildContext(input: BuildContextInput): Promise<ContextBundle> {
    const intent = this.intentClassifier.classify(input.user_message);
    const db = this.db;
    const personaSelector = this.personaSelector ?? (db ? new PersonaContextSelector(db) : undefined);
    const memorySelector = this.memorySelector ?? (db ? new MemoryContextSelector({ db }) : undefined);
    const conversationSelector = this.conversationSelector ?? (db ? new ConversationContextSelector(db) : undefined);
    const sourceSelector = this.sourceSelector ?? (db ? new SourceContextSelector(db) : undefined);
    const persona = personaSelector
      ? await personaSelector.selectPersonaFiles(intent)
      : { foundational_persona_files: [], relevant_persona_files: [] };
    const memory = memorySelector
      ? await memorySelector.selectMemory({ userMessage: input.user_message, intent })
      : {
          memory_documents: [],
          relevant_user_memories: [],
          cosmicq_context: [],
          active_commitments: [],
          recent_decisions: []
        };
    const recentConversationMessages = conversationSelector
      ? await conversationSelector.selectRecentMessages(input.conversation_id, 12)
      : [];
    const sourceChunks = sourceSelector
      ? await sourceSelector.selectSourceChunks({
          userMessage: input.user_message,
          intent,
          includeSources: input.include_sources,
          debug: input.debug,
          limit: 5
        })
      : [];
    const bundle: ContextBundle = {
      intent,
      core_system_identity: CORE_SYSTEM_IDENTITY,
      foundational_persona_files: persona.foundational_persona_files.length > 0
        ? persona.foundational_persona_files
        : [
            {
              slug: "sama_foundational_fallback",
              title: "Sama Foundational Fallback",
              category: "foundational",
              main_text: CORE_SYSTEM_IDENTITY,
              content_markdown: CORE_SYSTEM_IDENTITY,
              is_foundational: true,
              source_ids: [],
              text_length: CORE_SYSTEM_IDENTITY.length,
              fallback: true
            }
          ],
      relevant_persona_files: persona.relevant_persona_files,
      memory_documents: memory.memory_documents ?? [],
      relevant_user_memories: memory.relevant_user_memories,
      cosmicq_context: memory.cosmicq_context,
      active_commitments: memory.active_commitments,
      recent_decisions: memory.recent_decisions,
      recent_conversation_messages: recentConversationMessages,
      relevant_source_chunks: sourceChunks,
      response_rules: getResponseRules(intent.primary_intent),
      combined_master_loaded: Boolean(persona.combined_master_loaded),
      combined_master_reason: persona.combined_master_reason,
      budget_report: {
        max_words: input.max_context_words ?? 6000,
        total_words: 0,
        sections: []
      },
      debug_info: input.debug
        ? {
            retrieval_hints: intent.retrieval_hints,
            include_sources: Boolean(input.include_sources),
            conversation_id: input.conversation_id ?? null,
            warnings: persona.foundational_persona_files.some((file) => file.fallback)
              ? ["No foundational persona files were found; using fallback Sama Mentor identity."]
              : [],
            memory_documents_loaded: (memory.memory_documents ?? []).map((document) => ({
              slug: document.slug,
              title: document.title,
              memory_type: document.memory_type,
              text_length: document.main_text.length
            }))
          }
        : undefined
    };

    return this.budgetManager.applyBudget(bundle, input.max_context_words ?? 6000);
  }
}

export async function buildContextWithDatabase(input: BuildContextInput): Promise<ContextBundle> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    return await new ContextEngine({ db: pool }).buildContext(input);
  } finally {
    await pool.end();
  }
}

export function getResponseRules(intent: Intent): string[] {
  const defaultRules = [
    "Be direct.",
    "Be concise.",
    "No fluff.",
    "Give a concrete next action."
  ];

  switch (intent) {
    case "emotional_reset":
      return [
        ...defaultRules,
        "Acknowledge briefly.",
        "Do not become a therapist.",
        "Bring the founder back to action."
      ];
    case "fundraising":
      return [
        ...defaultRules,
        "Pressure-test timing, narrative, proof, and investor logic."
      ];
    case "product":
      return [
        ...defaultRules,
        "Force user/customer clarity.",
        "Avoid abstract product language."
      ];
    case "strategy":
      return [
        ...defaultRules,
        "Identify the highest-leverage decision.",
        "Call out vague ambition."
      ];
    case "execution":
    case "focus":
      return [
        ...defaultRules,
        "Reduce the response to the next 1-3 actions."
      ];
    default:
      return defaultRules;
  }
}
