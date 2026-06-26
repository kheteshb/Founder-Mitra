import { SamaMentorError } from "../../core/errors";
import type { Commitment } from "../../db/repositories/commitments";
import type { Message } from "../../db/repositories/conversations";
import type { Decision } from "../../db/repositories/decisions";
import type { Memory } from "../../db/repositories/memory";
import type { JsonObject } from "../../db/repositories/types";
import type { ContextPersonaFile } from "../context";
import type { ProactiveEventType } from "./proactiveEventTypes";

export interface GenerateProactiveMessageInput {
  event_type: ProactiveEventType;
  conversation_id?: string;
  debug?: boolean;
  dryRun?: boolean;
  metadataJson?: JsonObject;
}

export interface ProactiveContext {
  event_type: ProactiveEventType;
  current_founder_state: Memory[];
  active_commitments: Commitment[];
  overdue_commitments: Commitment[];
  due_soon_commitments: Commitment[];
  missed_commitments: Commitment[];
  cosmicq_context: Memory[];
  recent_decisions: Decision[];
  open_decisions: Decision[];
  founder_patterns: Memory[];
  recent_conversation_messages: Message[];
  persona_files: ContextPersonaFile[];
  summary: ProactiveContextSummary;
}

export interface ProactiveContextSummary {
  current_state_count: number;
  active_commitment_count: number;
  overdue_commitment_count: number;
  due_soon_commitment_count: number;
  missed_commitment_count: number;
  cosmicq_memory_count: number;
  recent_decision_count: number;
  open_decision_count: number;
  blindspot_count: number;
  recent_message_count: number;
  persona_file_slugs: string[];
}

export interface GenerateProactiveMessageOutput {
  event_type: ProactiveEventType;
  conversation_id?: string;
  assistant_message_id?: string;
  message: string;
  context_summary: ProactiveContextSummary;
  debug_info?: unknown;
  dryRun: boolean;
}

export interface ProactivePrompt {
  systemInstruction: string;
  messages: Array<{
    role: "user" | "assistant" | "system";
    content: string;
  }>;
}

export class ProactiveValidationError extends SamaMentorError {
  public constructor(message: string) {
    super(message, { code: "PROACTIVE_VALIDATION_ERROR" });
  }
}
