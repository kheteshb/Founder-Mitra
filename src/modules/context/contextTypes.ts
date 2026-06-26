import type { Commitment } from "../../db/repositories/commitments";
import type { Decision } from "../../db/repositories/decisions";
import type { Memory } from "../../db/repositories/memory";
import type { MemoryDocument } from "../../db/repositories/memoryDocuments";
import type { PersonaFile } from "../../db/repositories/personaFiles";
import type { Message } from "../../db/repositories/conversations";
import type { IntentClassification } from "./intentTypes";

export interface BuildContextInput {
  user_message: string;
  conversation_id?: string;
  debug?: boolean;
  include_sources?: boolean;
  max_context_words?: number;
}

export interface ContextPersonaFile {
  id?: string;
  slug: string;
  title: string;
  category: string;
  main_text: string;
  content_markdown?: string;
  is_foundational: boolean;
  source_ids: string[];
  text_length?: number;
  truncated?: boolean;
  original_text_length?: number;
  selection_reason?: string;
  fallback?: boolean;
}

export interface ContextMemory {
  id: string;
  memory_type: string;
  title: string;
  content: string;
  importance_score: number;
  confidence_score: number | null;
  status: string;
  updated_at: string;
}

export interface ContextMemoryDocument {
  id: string;
  memory_type: string;
  title: string;
  slug: string;
  main_text: string;
  status: string;
  updated_at: string;
  text_length?: number;
  truncated?: boolean;
  original_text_length?: number;
}

export interface ContextCommitment {
  id: string;
  title: string;
  description: string | null;
  status: string;
  due_at: string | null;
}

export interface ContextDecision {
  id: string;
  title: string;
  decision: string;
  status: string;
  created_at: string;
}

export interface ContextConversationMessage {
  id: string;
  role: string;
  content: string;
  created_at: string;
}

export interface ContextSourceChunk {
  chunk_id: string;
  source_id: string;
  source_title: string;
  source_url: string;
  source_type?: string | null;
  chunk_index: number;
  text: string;
  excerpt_length?: number;
  truncated?: boolean;
  original_text_length?: number;
  relevance_reason: string;
}

export interface BudgetSectionReport {
  section: keyof ContextBundle | string;
  item_count: number;
  approximate_words: number;
  truncated: boolean;
  dropped_item_count: number;
}

export interface ContextBudgetReport {
  max_words: number;
  total_words: number;
  sections: BudgetSectionReport[];
}

export interface ContextBundle {
  intent: IntentClassification;
  core_system_identity: string;
  foundational_persona_files: ContextPersonaFile[];
  relevant_persona_files: ContextPersonaFile[];
  memory_documents?: ContextMemoryDocument[];
  relevant_user_memories: ContextMemory[];
  cosmicq_context: ContextMemory[];
  active_commitments: ContextCommitment[];
  recent_decisions: ContextDecision[];
  recent_conversation_messages: ContextConversationMessage[];
  relevant_source_chunks: ContextSourceChunk[];
  response_rules: string[];
  budget_report: ContextBudgetReport;
  combined_master_loaded: boolean;
  combined_master_reason?: string;
  debug_info?: Record<string, unknown>;
}

export interface PersonaSelectionResult {
  foundational_persona_files: ContextPersonaFile[];
  relevant_persona_files: ContextPersonaFile[];
  combined_master_loaded?: boolean;
  combined_master_reason?: string;
}

export interface MemorySelectionResult {
  memory_documents?: ContextMemoryDocument[];
  relevant_user_memories: ContextMemory[];
  cosmicq_context: ContextMemory[];
  active_commitments: ContextCommitment[];
  recent_decisions: ContextDecision[];
}

export function mapPersonaFile(personaFile: PersonaFile): ContextPersonaFile {
  const mainText = personaFile.mainText || personaFile.contentMarkdown;

  return {
    id: personaFile.id,
    slug: personaFile.slug,
    title: personaFile.title,
    category: personaFile.category,
    main_text: mainText,
    content_markdown: mainText,
    is_foundational: personaFile.isFoundational,
    source_ids: personaFile.sourceIds,
    text_length: mainText.length
  };
}

export function getPersonaMainText(personaFile: { main_text?: string; content_markdown?: string }): string {
  return personaFile.main_text || personaFile.content_markdown || "";
}

export function mapMemory(memory: Memory): ContextMemory {
  return {
    id: memory.id,
    memory_type: memory.memoryType,
    title: memory.title,
    content: memory.content,
    importance_score: memory.importanceScore,
    confidence_score: memory.confidenceScore,
    status: memory.status,
    updated_at: memory.updatedAt.toISOString()
  };
}

export function mapMemoryDocument(memoryDocument: MemoryDocument): ContextMemoryDocument {
  return {
    id: memoryDocument.id,
    memory_type: memoryDocument.memoryType,
    title: memoryDocument.title,
    slug: memoryDocument.slug,
    main_text: memoryDocument.mainText,
    status: memoryDocument.status,
    updated_at: memoryDocument.updatedAt.toISOString(),
    text_length: memoryDocument.mainText.length
  };
}

export function mapCommitment(commitment: Commitment): ContextCommitment {
  return {
    id: commitment.id,
    title: commitment.title,
    description: commitment.description,
    status: commitment.status,
    due_at: commitment.dueAt?.toISOString() ?? null
  };
}

export function mapDecision(decision: Decision): ContextDecision {
  return {
    id: decision.id,
    title: decision.title,
    decision: decision.decision,
    status: decision.status,
    created_at: decision.createdAt.toISOString()
  };
}

export function mapConversationMessage(message: Message): ContextConversationMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    created_at: message.createdAt.toISOString()
  };
}
