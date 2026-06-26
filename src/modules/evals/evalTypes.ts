import type { HandleUserMessageOutput, MentorRuntime } from "../mentor";
import type { ModelProvider } from "../models";

export type EvalCategory =
  | "focus"
  | "users"
  | "fundraising"
  | "emotional_reset"
  | "ambition"
  | "product"
  | "positioning"
  | "hiring"
  | "commitment"
  | "source_grounding"
  | "memory";

export type EvalScoreDimension =
  | "directness"
  | "specificity"
  | "usefulness"
  | "actionability"
  | "persona_consistency"
  | "context_usage"
  | "memory_usage"
  | "concision"
  | "challenge_level"
  | "no_generic_fluff";

export const EVAL_SCORE_DIMENSIONS: EvalScoreDimension[] = [
  "directness",
  "specificity",
  "usefulness",
  "actionability",
  "persona_consistency",
  "context_usage",
  "memory_usage",
  "concision",
  "challenge_level",
  "no_generic_fluff"
];

export interface EvalSetupMemory {
  memory_type: string;
  title: string;
  content: string;
  importance_score?: number;
}

export interface EvalSetupPersonaFile {
  slug: string;
  title: string;
  content_markdown: string;
  is_foundational?: boolean;
}

export interface EvalSetupCommitment {
  title: string;
  description?: string;
  status?: string;
}

export interface EvalSetupDecision {
  title: string;
  decision: string;
  status?: string;
}

export interface EvalCaseSetup {
  memories?: EvalSetupMemory[];
  persona_files?: EvalSetupPersonaFile[];
  commitments?: EvalSetupCommitment[];
  decisions?: EvalSetupDecision[];
  cosmicq_context?: EvalSetupMemory[];
}

export interface EvalCase {
  id: string;
  title: string;
  category: EvalCategory;
  user_message: string;
  setup?: EvalCaseSetup;
  expected_behavior: string[];
  bad_behavior: string[];
  required_context_usage?: string[];
  scoring_focus: EvalScoreDimension[];
}

export interface EvalRubricDimension {
  dimension: EvalScoreDimension;
  description: string;
  score_1: string;
  score_5: string;
  score_10: string;
}

export type EvalScores = Record<EvalScoreDimension, number>;

export interface EvalScoringResult {
  scores: EvalScores;
  overall_score: number;
  pass: boolean;
  failure_reasons: string[];
  improvement_suggestions: string[];
  scoring_mode: EvalScoringMode;
}

export type EvalScoringMode = "rule" | "model";

export interface EvalCaseResult {
  case_id: string;
  title: string;
  category: EvalCategory;
  user_message: string;
  response: string;
  runtime_output?: HandleUserMessageOutput;
  scores: EvalScores;
  overall_score: number;
  pass: boolean;
  failure_reasons: string[];
  improvement_suggestions: string[];
  scoring_mode: EvalScoringMode;
  runtime_error?: string;
  debug_info?: unknown;
  report_paths?: EvalSavedReportPaths;
}

export interface EvalReport {
  generated_at: string;
  total_cases: number;
  passed_count: number;
  failed_count: number;
  average_score: number;
  average_scores_by_dimension: EvalScores;
  weakest_cases: Array<{
    case_id: string;
    title: string;
    overall_score: number;
  }>;
  strongest_cases: Array<{
    case_id: string;
    title: string;
    overall_score: number;
  }>;
  results: EvalCaseResult[];
}

export interface EvalSavedReportPaths {
  json: string;
  markdown: string;
}

export interface RunEvalOptions {
  useRealModel?: boolean;
  mockModel?: boolean;
  saveReport?: boolean;
  debug?: boolean;
  scoringMode?: EvalScoringMode;
  reportDir?: string;
}

export interface EvalRunnerDependencies {
  runtime?: MentorRuntime;
  modelProvider?: ModelProvider;
  reportDir?: string;
}

export interface EvalRunOutput {
  report: EvalReport;
  savedReportPaths?: EvalSavedReportPaths;
}

export interface EvalScorerInput {
  evalCase: EvalCase;
  response: string;
  runtimeOutput?: HandleUserMessageOutput;
  mode?: EvalScoringMode;
  modelProvider?: ModelProvider;
}
