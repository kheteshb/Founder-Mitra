import type { ContextBundle, IntentClassification } from "../context";

export interface MentorCriticScores {
  persona_consistency: number;
  specificity: number;
  usefulness: number;
  actionability: number;
  concision: number;
  grounding: number;
}

export interface MentorCriticInput {
  user_message: string;
  draft_response: string;
  context_bundle: ContextBundle;
  intent: IntentClassification;
}

export interface MentorCriticResult {
  pass: boolean;
  issues: string[];
  suggested_revision?: string;
  scores: MentorCriticScores;
  reason: string;
}

export interface MentorRevisionInput extends MentorCriticInput {
  critic_result: MentorCriticResult;
}

export interface MentorCriticModelOutput {
  pass: boolean;
  issues: string[];
  suggested_revision?: string | null;
  scores: MentorCriticScores;
  reason: string;
}

export type FinalResponseSource = "draft" | "revised" | "draft_after_revision_failed";

export interface MentorCriticDebugInfo {
  critic_result?: MentorCriticResult;
  critic_status?: "passed" | "revised" | "failed_open" | "skipped";
  critic_skipped_reason?: string;
  critic_error?: unknown;
  revision_attempted: boolean;
  final_response_source: FinalResponseSource;
  revision_warning?: string;
}
