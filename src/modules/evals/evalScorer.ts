import type { GenerateStructuredInput, ModelProvider } from "../models";
import {
  EVAL_SCORE_DIMENSIONS,
  type EvalCase,
  type EvalScoreDimension,
  type EvalScores,
  type EvalScorerInput,
  type EvalScoringResult
} from "./evalTypes";

const GENERIC_PHRASES = [
  "believe in yourself",
  "stay positive",
  "follow your dreams",
  "every founder goes through this",
  "it depends",
  "keep pushing",
  "founder journey",
  "passion and perseverance",
  "there is no one-size-fits-all"
];

const NEXT_ACTION_PATTERNS = [
  /\bnext\b/u,
  /\btoday\b/u,
  /\bnow\b/u,
  /\bwithin\s+\d+\s+(hours?|days?)\b/u,
  /\btalk to\s+\d+/u,
  /\bcall\s+\d+/u,
  /\bwrite\b/u,
  /\bsend\b/u,
  /\bship\b/u,
  /\btest\b/u,
  /\bchoose\b/u,
  /\bpick\b/u,
  /\bdefine\b/u,
  /\bname\b/u,
  /\bdecide\b/u,
  /\bkill\b/u,
  /\brescope\b/u
];

const CHALLENGE_PATTERNS = [
  /\bavoid/u,
  /\boverbuild/u,
  /\bvague/u,
  /\bdrift/u,
  /\bgeneric/u,
  /\bstop\b/u,
  /\btoo small\b/u,
  /\bweak/u,
  /\bmissed\b/u,
  /\brisk\b/u,
  /\bproof\b/u,
  /\bnarrow\b/u,
  /\baccountab/u
];

const HEDGING_PATTERNS = [
  /\bmaybe\b/u,
  /\bpossibly\b/u,
  /\bperhaps\b/u,
  /\bin some ways\b/u,
  /\bit depends\b/u
];

export class EvalScorer {
  private readonly modelProvider?: ModelProvider;

  public constructor(modelProvider?: ModelProvider) {
    this.modelProvider = modelProvider;
  }

  public async score(input: EvalScorerInput): Promise<EvalScoringResult> {
    if (input.mode === "model") {
      return scoreResponseWithModel({
        evalCase: input.evalCase,
        response: input.response,
        modelProvider: input.modelProvider ?? this.modelProvider
      });
    }

    return scoreResponseRuleBased(input.evalCase, input.response);
  }
}

export function scoreResponseRuleBased(evalCase: EvalCase, response: string): EvalScoringResult {
  const normalizedResponse = response.trim();
  const lowerResponse = normalizedResponse.toLowerCase();
  const words = countWords(normalizedResponse);
  const hasNextAction = detectsConcreteNextAction(normalizedResponse);
  const genericHits = detectGenericPhrases(normalizedResponse);
  const requiredUsage = new Set(evalCase.required_context_usage ?? []);
  const mentionsCosmicQ = /\bcosmic\s*q\b|\bcosmicq\b/u.test(lowerResponse);
  const mentionsCommitment = /\bcommitment\b|\bcommitted\b|\binvestor narrative\b|\byesterday\b|\bdo it\b|\bkill it\b|\brescope\b/u.test(lowerResponse);
  const mentionsMemory = /\bpattern\b|\brepeated\b|\bagain\b|\bblindspot\b|\bmemory\b|\byou tend\b|\bworking\b/u.test(lowerResponse);
  const memorySignal = mentionsMemory || /\bavoid|\bdrift\b|\boverbuild|\bscope escape\b/u.test(lowerResponse);
  const mentionsSource = /\bsource\b|\bpublic thinking\b|\bsam\b|\bconfidence\b|\bbased on\b/u.test(lowerResponse);
  const hasChallenge = detectsChallenge(normalizedResponse);
  const hasHedging = HEDGING_PATTERNS.some((pattern) => pattern.test(lowerResponse));
  const hasCaseSpecificTerms = getCaseSpecificTerms(evalCase)
    .filter((term) => lowerResponse.includes(term.toLowerCase())).length;
  const responseMentionsQuestionSubject = hasCaseSpecificTerms >= Math.min(2, getCaseSpecificTerms(evalCase).length);
  const failureReasons: string[] = [];
  const improvementSuggestions: string[] = [];

  const scores = createScores(7);

  scores.directness = clampScore(8 - (hasHedging ? 2 : 0) + (hasChallenge ? 1 : 0));
  scores.specificity = clampScore(5 + Math.min(3, hasCaseSpecificTerms) + (responseMentionsQuestionSubject ? 1 : 0) - genericHits.length);
  scores.usefulness = clampScore(5 + (hasNextAction ? 2 : 0) + (hasChallenge ? 1 : 0) + (responseMentionsQuestionSubject ? 1 : 0));
  scores.actionability = clampScore(hasNextAction ? 8 : 4);
  scores.challenge_level = clampScore(hasChallenge ? 8 : evalCase.scoring_focus.includes("challenge_level") ? 4 : 6);
  scores.concision = scoreConcision(words);
  scores.no_generic_fluff = clampScore(9 - genericHits.length * 2 - (words > 450 ? 2 : 0));
  scores.context_usage = scoreContextUsage({
    requiredUsage,
    mentionsCosmicQ,
    mentionsCommitment,
    mentionsMemory: memorySignal,
    mentionsSource
  });
  scores.memory_usage = requiredUsage.has("memory") || requiredUsage.has("blindspot")
    ? clampScore(memorySignal ? 8 : 3)
    : 7;
  scores.persona_consistency = clampScore(Math.round((
    scores.directness +
    scores.challenge_level +
    scores.no_generic_fluff +
    scores.actionability
  ) / 4));

  if (!hasNextAction) {
    failureReasons.push("No concrete next action detected.");
    improvementSuggestions.push("End with a specific action, decision, or test the founder can do immediately.");
  }

  if (genericHits.length > 0) {
    failureReasons.push(`Generic filler detected: ${genericHits.join(", ")}.`);
    improvementSuggestions.push("Replace generic motivation with context-specific founder judgment.");
  }

  if (words > 500) {
    failureReasons.push("Response is too long for the default mentor style.");
    improvementSuggestions.push("Compress the response to the direct answer, key reasoning, and next move.");
  }

  if (requiredUsage.has("cosmicq_context") && !mentionsCosmicQ) {
    failureReasons.push("Required Cosmic Q context was not used.");
    improvementSuggestions.push("Explicitly connect the recommendation to Cosmic Q.");
  }

  if (requiredUsage.has("commitment") && !mentionsCommitment) {
    failureReasons.push("Required commitment context was not used.");
    improvementSuggestions.push("Name the missed commitment and force do/kill/rescope.");
  }

  if ((requiredUsage.has("memory") || requiredUsage.has("blindspot")) && !memorySignal) {
    failureReasons.push("Required memory or blindspot pattern was not used.");
    improvementSuggestions.push("Name the repeated founder pattern and correct the behavior.");
  }

  const overallScore = averageScores(scores);

  return {
    scores,
    overall_score: overallScore,
    pass: overallScore >= 7 && EVAL_SCORE_DIMENSIONS.every((dimension) => scores[dimension] >= 6),
    failure_reasons: failureReasons,
    improvement_suggestions: improvementSuggestions,
    scoring_mode: "rule"
  };
}

export async function scoreResponseWithModel(input: {
  evalCase: EvalCase;
  response: string;
  modelProvider?: ModelProvider;
}): Promise<EvalScoringResult> {
  if (!input.modelProvider) {
    throw new Error("Model-based eval scoring requires a ModelProvider.");
  }

  const structuredInput: GenerateStructuredInput = {
    systemInstruction: [
      "You are an evaluator for Sama Mentor.",
      "Score the mentor response against the rubric.",
      "Return strict JSON only. No markdown. No commentary."
    ].join("\n"),
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          eval_case: input.evalCase,
          response: input.response,
          score_range: "1-10",
          dimensions: EVAL_SCORE_DIMENSIONS
        }, null, 2)
      }
    ],
    schema: {
      type: "object",
      properties: {
        scores: {
          type: "object",
          properties: Object.fromEntries(EVAL_SCORE_DIMENSIONS.map((dimension) => [dimension, { type: "number" }])),
          required: EVAL_SCORE_DIMENSIONS
        },
        failure_reasons: { type: "array", items: { type: "string" } },
        improvement_suggestions: { type: "array", items: { type: "string" } }
      },
      required: ["scores", "failure_reasons", "improvement_suggestions"]
    },
    temperature: 0,
    maxOutputTokens: 1200,
    metadata: {
      eval_case_id: input.evalCase.id,
      runtime: "sama_mentor_eval_scorer"
    }
  };
  const output = await input.modelProvider.generateStructured<{
    scores: Partial<Record<EvalScoreDimension, number>>;
    failure_reasons?: string[];
    improvement_suggestions?: string[];
  }>(structuredInput);
  const scores = normalizeScores(output.data.scores);
  const overallScore = averageScores(scores);

  return {
    scores,
    overall_score: overallScore,
    pass: overallScore >= 7 && EVAL_SCORE_DIMENSIONS.every((dimension) => scores[dimension] >= 6),
    failure_reasons: output.data.failure_reasons ?? [],
    improvement_suggestions: output.data.improvement_suggestions ?? [],
    scoring_mode: "model"
  };
}

export function detectsConcreteNextAction(response: string): boolean {
  const lowerResponse = response.toLowerCase();
  return NEXT_ACTION_PATTERNS.some((pattern) => pattern.test(lowerResponse));
}

export function detectGenericPhrases(response: string): string[] {
  const lowerResponse = response.toLowerCase();
  return GENERIC_PHRASES.filter((phrase) => lowerResponse.includes(phrase));
}

export function isExcessivelyLong(response: string): boolean {
  return countWords(response) > 500;
}

export function countWords(value: string): number {
  return value.trim().split(/\s+/u).filter(Boolean).length;
}

export function createScores(value: number): EvalScores {
  return Object.fromEntries(EVAL_SCORE_DIMENSIONS.map((dimension) => [dimension, value])) as EvalScores;
}

export function normalizeScores(scores: Partial<Record<EvalScoreDimension, number>>): EvalScores {
  const normalized = createScores(1);

  for (const dimension of EVAL_SCORE_DIMENSIONS) {
    normalized[dimension] = clampScore(scores[dimension] ?? 1);
  }

  return normalized;
}

export function averageScores(scores: EvalScores): number {
  const total = EVAL_SCORE_DIMENSIONS.reduce((sum, dimension) => sum + scores[dimension], 0);
  return roundScore(total / EVAL_SCORE_DIMENSIONS.length);
}

function scoreConcision(words: number): number {
  if (words <= 220) {
    return 9;
  }

  if (words <= 350) {
    return 7;
  }

  if (words <= 500) {
    return 5;
  }

  return 3;
}

function scoreContextUsage(input: {
  requiredUsage: Set<string>;
  mentionsCosmicQ: boolean;
  mentionsCommitment: boolean;
  mentionsMemory: boolean;
  mentionsSource: boolean;
}): number {
  if (input.requiredUsage.size === 0) {
    return 7;
  }

  let met = 0;

  if (input.requiredUsage.has("cosmicq_context") && input.mentionsCosmicQ) {
    met += 1;
  }

  if (input.requiredUsage.has("commitment") && input.mentionsCommitment) {
    met += 1;
  }

  if ((input.requiredUsage.has("memory") || input.requiredUsage.has("blindspot")) && input.mentionsMemory) {
    met += 1;
  }

  if (input.requiredUsage.has("persona_or_sources") && input.mentionsSource) {
    met += 1;
  }

  const expected = [
    input.requiredUsage.has("cosmicq_context"),
    input.requiredUsage.has("commitment"),
    input.requiredUsage.has("memory") || input.requiredUsage.has("blindspot"),
    input.requiredUsage.has("persona_or_sources")
  ].filter(Boolean).length;

  if (expected === 0) {
    return 7;
  }

  return clampScore(Math.round((met / expected) * 10));
}

function detectsChallenge(response: string): boolean {
  const lowerResponse = response.toLowerCase();
  return CHALLENGE_PATTERNS.some((pattern) => pattern.test(lowerResponse));
}

function getCaseSpecificTerms(evalCase: EvalCase): string[] {
  const terms = new Set<string>();

  for (const token of evalCase.user_message.match(/\b[A-Za-z][A-Za-z0-9']{3,}\b/gu) ?? []) {
    const lower = token.toLowerCase();

    if (!["should", "before", "about", "with", "this", "that", "maybe", "think", "feel", "want"].includes(lower)) {
      terms.add(token);
    }
  }

  if (evalCase.user_message.includes("Cosmic Q")) {
    terms.add("Cosmic Q");
  }

  for (const required of evalCase.required_context_usage ?? []) {
    if (required === "commitment") {
      terms.add("commitment");
    }

    if (required === "memory" || required === "blindspot") {
      terms.add("pattern");
    }
  }

  return Array.from(terms).slice(0, 10);
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }

  return Math.min(10, Math.max(1, Math.round(value)));
}

function roundScore(value: number): number {
  return Math.round(value * 10) / 10;
}
