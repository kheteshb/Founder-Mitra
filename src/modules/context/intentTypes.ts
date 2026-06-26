export const INTENTS = [
  "decision",
  "strategy",
  "execution",
  "emotional_reset",
  "fundraising",
  "product",
  "hiring",
  "ambition",
  "focus",
  "weekly_review",
  "memory_review",
  "source_grounding",
  "generic"
] as const;

export type Intent = typeof INTENTS[number];

export interface IntentClassification {
  primary_intent: Intent;
  secondary_intents: Intent[];
  confidence_score: number;
  reason: string;
  retrieval_hints: string[];
}
