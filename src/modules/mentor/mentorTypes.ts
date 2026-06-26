import { SamaMentorError } from "../../core/errors";
import { getPersonaMainText } from "../context";
import type {
  ContextBundle,
  ContextBudgetReport,
  ContextPersonaFile,
  IntentClassification
} from "../context";

export interface HandleUserMessageInput {
  conversation_id?: string;
  message: string;
  debug?: boolean;
  runCritic?: boolean;
  memoryWriteback?: boolean;
  showPrompt?: boolean;
}

export interface HandleUserMessageStreamInput extends HandleUserMessageInput {
  onToken?: (text: string) => void | Promise<void>;
  onRuntimeEvent?: (event: RuntimeTraceStep) => void | Promise<void>;
  onGenerationComplete?: (info: { conversation_id: string }) => void | Promise<void>;
}

export interface RuntimeTraceStep {
  step: string;
  status: string;
  [key: string]: unknown;
}

export interface ContextSummary {
  primary_intent: string;
  selected_persona_files: Array<{
    slug: string;
    title: string;
    category: string;
    text_length: number;
    foundational: boolean;
  }>;
  foundational_persona_files: Array<{
    slug: string;
    title: string;
    category: string;
    text_length: number;
  }>;
  relevant_persona_files: Array<{
    slug: string;
    title: string;
    category: string;
    text_length: number;
  }>;
  source_excerpts: Array<{
    title: string;
    source_type: string | null;
    excerpt_length: number;
  }>;
  memory_documents_loaded: Array<{
    slug: string;
    title: string;
    memory_type: string;
    text_length: number;
  }>;
  total_memory_document_words: number;
  combined_master_loaded: boolean;
  combined_master_reason?: string;
  total_persona_words: number;
  memory_counts_by_type: Record<string, number>;
  cosmicq_memory_count: number;
  active_commitment_count: number;
  recent_decision_count: number;
  recent_message_count: number;
  source_chunk_count: number;
  budget: {
    max_words: number;
    total_words: number;
    truncated_sections: string[];
  };
}

export interface HandleUserMessageOutput {
  conversation_id: string;
  message_id: string;
  assistant_message_id: string;
  response: string;
  intent: IntentClassification;
  context_summary: ContextSummary;
  debug_info?: unknown;
}

export interface MentorPrompt {
  systemInstruction: string;
  messages: Array<{
    role: "user" | "assistant" | "system";
    content: string;
  }>;
}

export interface MentorRuntime {
  handleUserMessage(input: HandleUserMessageInput): Promise<HandleUserMessageOutput>;
  handleUserMessageStream?(input: HandleUserMessageStreamInput): Promise<HandleUserMessageOutput>;
}

export class MentorValidationError extends SamaMentorError {
  public constructor(message: string) {
    super(message, { code: "MENTOR_VALIDATION_ERROR" });
  }
}

export class MentorRuntimeError extends SamaMentorError {
  public constructor(message: string, cause?: unknown) {
    super(message, { code: "MENTOR_RUNTIME_ERROR", cause });
  }
}

export function buildContextSummary(contextBundle: ContextBundle): ContextSummary {
  const personaFiles = [
    ...contextBundle.foundational_persona_files.map((file) => summarizePersona(file, true)),
    ...contextBundle.relevant_persona_files.map((file) => summarizePersona(file, false))
  ];
  const memoryCountsByType = contextBundle.relevant_user_memories.reduce<Record<string, number>>((counts, memory) => {
    counts[memory.memory_type] = (counts[memory.memory_type] ?? 0) + 1;
    return counts;
  }, {});

  return {
    primary_intent: contextBundle.intent.primary_intent,
    selected_persona_files: personaFiles,
    foundational_persona_files: contextBundle.foundational_persona_files.map((file) => summarizePersonaFileForDebug(file)),
    relevant_persona_files: contextBundle.relevant_persona_files.map((file) => summarizePersonaFileForDebug(file)),
    source_excerpts: contextBundle.relevant_source_chunks.map((chunk) => ({
      title: chunk.source_title,
      source_type: chunk.source_type ?? null,
      excerpt_length: chunk.excerpt_length ?? chunk.text.length
    })),
    memory_documents_loaded: (contextBundle.memory_documents ?? []).map((document) => ({
      slug: document.slug,
      title: document.title,
      memory_type: document.memory_type,
      text_length: document.main_text.length
    })),
    total_memory_document_words: (contextBundle.memory_documents ?? []).reduce((sum, document) =>
      sum + countWords(document.main_text), 0),
    combined_master_loaded: contextBundle.combined_master_loaded,
    combined_master_reason: contextBundle.combined_master_reason,
    total_persona_words: [
      ...contextBundle.foundational_persona_files,
      ...contextBundle.relevant_persona_files
    ].reduce((sum, file) => sum + countWords(getPersonaMainText(file)), 0),
    memory_counts_by_type: memoryCountsByType,
    cosmicq_memory_count: contextBundle.cosmicq_context.length,
    active_commitment_count: contextBundle.active_commitments.length,
    recent_decision_count: contextBundle.recent_decisions.length,
    recent_message_count: contextBundle.recent_conversation_messages.length,
    source_chunk_count: contextBundle.relevant_source_chunks.length,
    budget: summarizeBudget(contextBundle.budget_report)
  };
}

function countWords(value: string): number {
  return value.trim().split(/\s+/u).filter(Boolean).length;
}

function summarizePersona(file: ContextPersonaFile, foundational: boolean): ContextSummary["selected_persona_files"][number] {
  return {
    slug: file.slug,
    title: file.title,
    category: file.category,
    text_length: getPersonaMainText(file).length,
    foundational
  };
}

function summarizePersonaFileForDebug(file: ContextPersonaFile): ContextSummary["foundational_persona_files"][number] {
  return {
    slug: file.slug,
    title: file.title,
    category: file.category,
    text_length: getPersonaMainText(file).length
  };
}

function summarizeBudget(budgetReport: ContextBudgetReport): ContextSummary["budget"] {
  return {
    max_words: budgetReport.max_words,
    total_words: budgetReport.total_words,
    truncated_sections: budgetReport.sections
      .filter((section) => section.truncated)
      .map((section) => String(section.section))
  };
}
