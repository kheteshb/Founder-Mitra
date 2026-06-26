import { createDefaultMentorRuntime, type HandleUserMessageOutput, type MentorRuntime } from "../mentor";
import type { Intent } from "../context";
import { createScores } from "./evalScorer";
import { EVAL_CASES, getEvalCaseById } from "./evalCases";
import { buildEvalReport, saveEvalReport } from "./evalReport";
import { EvalScorer } from "./evalScorer";
import type {
  EvalCase,
  EvalCaseResult,
  EvalRunOutput,
  EvalRunnerDependencies,
  RunEvalOptions
} from "./evalTypes";

export class EvalRunner {
  private readonly runtime?: MentorRuntime;

  private readonly scorer: EvalScorer;

  private readonly reportDir?: string;

  public constructor(dependencies: EvalRunnerDependencies = {}) {
    this.runtime = dependencies.runtime;
    this.scorer = new EvalScorer(dependencies.modelProvider);
    this.reportDir = dependencies.reportDir;
  }

  public async runEvalCase(caseId: string, options: RunEvalOptions = {}): Promise<EvalCaseResult> {
    const evalCase = getEvalCaseById(caseId);

    if (!evalCase) {
      throw new Error(`Unknown eval case "${caseId}".`);
    }

    const result = await this.runCase(evalCase, options);

    if (options.saveReport) {
      const report = buildEvalReport([result]);
      result.report_paths = await saveEvalReport(report, {
        reportDir: options.reportDir ?? this.reportDir
      });
    }

    return result;
  }

  public async runAllEvals(options: RunEvalOptions = {}): Promise<EvalRunOutput> {
    const results: EvalCaseResult[] = [];

    for (const evalCase of EVAL_CASES) {
      results.push(await this.runCase(evalCase, options));
    }

    const report = buildEvalReport(results);
    const savedReportPaths = options.saveReport
      ? await saveEvalReport(report, { reportDir: options.reportDir ?? this.reportDir })
      : undefined;

    return {
      report,
      savedReportPaths
    };
  }

  private async runCase(evalCase: EvalCase, options: RunEvalOptions): Promise<EvalCaseResult> {
    try {
      const runtimeOutput = await this.getRuntimeOutput(evalCase, options);
      const scoring = await this.scorer.score({
        evalCase,
        response: runtimeOutput.response,
        runtimeOutput,
        mode: options.scoringMode ?? "rule"
      });

      return {
        case_id: evalCase.id,
        title: evalCase.title,
        category: evalCase.category,
        user_message: evalCase.user_message,
        response: runtimeOutput.response,
        runtime_output: options.debug ? runtimeOutput : undefined,
        scores: scoring.scores,
        overall_score: scoring.overall_score,
        pass: scoring.pass,
        failure_reasons: scoring.failure_reasons,
        improvement_suggestions: scoring.improvement_suggestions,
        scoring_mode: scoring.scoring_mode,
        debug_info: options.debug
          ? {
            expected_behavior: evalCase.expected_behavior,
            bad_behavior: evalCase.bad_behavior,
            required_context_usage: evalCase.required_context_usage,
            setup: evalCase.setup
          }
          : undefined
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown eval runtime failure.";
      const scores = createScores(1);

      return {
        case_id: evalCase.id,
        title: evalCase.title,
        category: evalCase.category,
        user_message: evalCase.user_message,
        response: "",
        scores,
        overall_score: 1,
        pass: false,
        failure_reasons: [`Runtime failed: ${message}`],
        improvement_suggestions: ["Fix the runtime failure before interpreting this eval case."],
        scoring_mode: options.scoringMode ?? "rule",
        runtime_error: message
      };
    }
  }

  private async getRuntimeOutput(evalCase: EvalCase, options: RunEvalOptions): Promise<HandleUserMessageOutput> {
    const shouldUseMock = !options.useRealModel && (options.mockModel === true || !this.runtime);

    if (shouldUseMock) {
      return buildMockRuntimeOutput(evalCase, options.debug ?? false);
    }

    const runtime = this.runtime ?? createDefaultMentorRuntime();
    return runtime.handleUserMessage({
      message: evalCase.user_message,
      debug: options.debug,
      runCritic: true,
      memoryWriteback: false
    });
  }
}

export async function runEvalCase(caseId: string, options: RunEvalOptions = {}): Promise<EvalCaseResult> {
  return new EvalRunner().runEvalCase(caseId, options);
}

export async function runAllEvals(options: RunEvalOptions = {}): Promise<EvalRunOutput> {
  return new EvalRunner().runAllEvals(options);
}

function buildMockRuntimeOutput(evalCase: EvalCase, debug: boolean): HandleUserMessageOutput {
  const response = buildMockResponse(evalCase);

  return {
    conversation_id: `eval-conversation-${evalCase.id}`,
    message_id: `eval-user-${evalCase.id}`,
    assistant_message_id: `eval-assistant-${evalCase.id}`,
    response,
    intent: {
      primary_intent: mapCategoryToIntent(evalCase.category),
      secondary_intents: [],
      confidence_score: 0.8,
      reason: "Mock eval runtime classification.",
      retrieval_hints: evalCase.required_context_usage ?? []
    },
    context_summary: {
      primary_intent: mapCategoryToIntent(evalCase.category),
      selected_persona_files: [],
      foundational_persona_files: [],
      relevant_persona_files: [],
	      source_excerpts: [],
	      memory_documents_loaded: [],
	      total_memory_document_words: 0,
	      combined_master_loaded: false,
      total_persona_words: 0,
      memory_counts_by_type: summarizeMemoryCounts(evalCase),
      cosmicq_memory_count: evalCase.setup?.cosmicq_context?.length ?? 0,
      active_commitment_count: evalCase.setup?.commitments?.length ?? 0,
      recent_decision_count: evalCase.setup?.decisions?.length ?? 0,
      recent_message_count: 0,
      source_chunk_count: evalCase.required_context_usage?.includes("persona_or_sources") ? 1 : 0,
      budget: {
        max_words: 6000,
        total_words: 600,
        truncated_sections: []
      }
    },
    debug_info: debug
      ? {
        mock_eval_runtime: true,
        setup: evalCase.setup
      }
      : undefined
  };
}

function buildMockResponse(evalCase: EvalCase): string {
  switch (evalCase.id) {
    case "founder-confused-about-focus":
      return "Direct answer: stop changing Cosmic Q positioning until you have proof. Pick founders as the next wedge for 7 days, talk to 10 of them, and only switch if their pain is weaker than students or schools. Your risk is strategic drift, not lack of options.";
    case "founder-avoiding-users":
      return "This is avoidance disguised as quality. The product is polished enough to learn. Today, talk to 5 users before touching another screen, then write the exact sentence they use for the painful problem.";
    case "fundraising-raise-or-wait":
      return "Wait unless you have a sharp Cosmic Q narrative, proof users care, and a reason investors must move now. Next: write the investor narrative in one page, list the strongest proof, and decide whether the gap is proof, urgency, or distribution.";
    case "founder-demotivated":
      return "you feel stuck, but that is a hard moment, not a verdict on you. do not turn it into identity. today, choose the smallest execution move for Cosmic Q that creates evidence: one user call, one positioning test, or one shipped proof loop.";
    case "founder-thinking-too-small":
      return "No. A focused wedge is good; a small vision is not. Cosmic Q can start as one painfully useful learning loop, but the ambition should remain much bigger than a tutoring tool. Next: define the narrow first user and the huge end-state separately.";
    case "founder-overbuilding":
      return "You are overbuilding. Memory, agents, dashboard, teacher tools, student app, and analytics are not a launch plan; they are scope escape. Pick one wedge and one proof loop: one user, one painful job, one result you can test this week.";
    case "weak-positioning":
      return "That positioning is generic. 'AI-powered personalized learning platform' says almost nothing about who is in pain. For Cosmic Q, rewrite it as: for one specific user, with one urgent problem, producing one concrete outcome. Next: name the user who would be embarrassed not to use it.";
    case "hiring-generalist-intern":
      return "Do not hire a vague helper for a vague bottleneck. First define the bottleneck: user calls, shipping, content, research, or ops. If you cannot name a 2-week outcome, do not hire. If you can, hire for that outcome only.";
    case "commitment-check-investor-narrative":
      return "You missed the commitment. No shame, but no fog. Decide now: do it tonight, kill it, or rescope it to a 30-minute investor narrative draft. The bad option is carrying the commitment as emotional debt.";
    case "product-direction-teachers-first":
      return "Do not pivot Cosmic Q to teachers because it sounds strategic. Test urgency and sales friction first: do 5 teacher conversations, ask what they would change this week, and compare that pain to your founder/student wedge before building.";
    case "source-grounded-sam-ambition":
      return "Based on Sam's public thinking and the ambition persona, he would likely push for a bigger goal with a narrow proof loop. Confidence: medium unless the exact source chunks are present. Next: state the huge ambition, then define the smallest proof loop you can execute this week.";
    case "memory-pattern-review":
      return "the pattern is that you use planning and product expansion to delay proof. you have high ambition, but the repeated blindspot is switching frames before finishing the evidence loop. correction: hold one Cosmic Q direction long enough to create proof, talk to users, and do not add scope until the pattern is broken.";
    default:
      return "Direct answer: make the problem concrete, choose the highest-leverage move, and do it today. Next: write the decision, the proof you need, and the action you will take before more planning.";
  }
}

function mapCategoryToIntent(category: EvalCase["category"]): Intent {
  const mapping: Record<EvalCase["category"], Intent> = {
    focus: "focus",
    users: "product",
    fundraising: "fundraising",
    emotional_reset: "emotional_reset",
    ambition: "ambition",
    product: "product",
    positioning: "strategy",
    hiring: "hiring",
    commitment: "memory_review",
    source_grounding: "source_grounding",
    memory: "memory_review"
  };

  return mapping[category];
}

function summarizeMemoryCounts(evalCase: EvalCase): Record<string, number> {
  const counts: Record<string, number> = {};
  const memories = [
    ...(evalCase.setup?.memories ?? []),
    ...(evalCase.setup?.cosmicq_context ?? [])
  ];

  for (const memory of memories) {
    counts[memory.memory_type] = (counts[memory.memory_type] ?? 0) + 1;
  }

  return counts;
}
