import type { IntentClassification } from "../context";

export const RESPONSE_MODES = [
  "presence_check",
  "casual_chat",
  "identity_onboarding",
  "self_knowledge_query",
  "mentor_commitment",
  "simple_concept",
  "founder_advice",
  "founder_stuck",
  "decision",
  "strategy",
  "execution_focus",
  "accountability_review",
  "emotional_reset",
  "source_grounded",
  "deep_work",
  "proactive_checkin"
] as const;

export type ResponseMode = typeof RESPONSE_MODES[number];

export interface ResponseModeClassification {
  response_mode: ResponseMode;
  intent: IntentClassification;
  confidence_score: number;
  reason: string;
  retrieval_hints: string[];
  current_working_memory_should_act: boolean;
  current_working_memory_action_reason: string;
  critic_default: boolean;
  memory_writeback_default: boolean;
}

export interface EscalationDecision {
  answer_fast: boolean;
  deep_context_required: boolean;
  reason: string;
}
