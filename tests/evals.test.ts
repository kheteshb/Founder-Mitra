import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  EVAL_CASES,
  EVAL_RUBRIC,
  EVAL_SCORE_DIMENSIONS,
  EvalRunner,
  buildEvalReport,
  detectGenericPhrases,
  detectsConcreteNextAction,
  formatMarkdownEvalReport,
  isExcessivelyLong,
  parseEvalCliArgs,
  runEvalCli,
  scoreResponseRuleBased,
  validateEvalCliOptions,
  validateRubric,
  type EvalCaseResult,
  type EvalRunOutput
} from "../src/modules/evals";
import type { MentorRuntime } from "../src/modules/mentor";

test("eval cases have required fields and unique IDs", () => {
  assert.ok(EVAL_CASES.length >= 12);
  assert.equal(new Set(EVAL_CASES.map((evalCase) => evalCase.id)).size, EVAL_CASES.length);

  for (const evalCase of EVAL_CASES) {
    assert.ok(evalCase.id);
    assert.ok(evalCase.title);
    assert.ok(evalCase.category);
    assert.ok(evalCase.user_message);
    assert.ok(evalCase.expected_behavior.length > 0);
    assert.ok(evalCase.bad_behavior.length > 0);
    assert.ok(evalCase.scoring_focus.length > 0);
  }
});

test("rubric covers every scoring dimension with score descriptions", () => {
  assert.equal(validateRubric().length, 0);
  assert.equal(EVAL_RUBRIC.length, EVAL_SCORE_DIMENSIONS.length);

  for (const dimension of EVAL_SCORE_DIMENSIONS) {
    const rubric = EVAL_RUBRIC.find((entry) => entry.dimension === dimension);
    assert.ok(rubric);
    assert.ok(rubric.description);
    assert.ok(rubric.score_1);
    assert.ok(rubric.score_5);
    assert.ok(rubric.score_10);
  }
});

test("rule scorer detects concrete next action", () => {
  assert.equal(detectsConcreteNextAction("Today, talk to 5 users and write what they say."), true);

  const evalCase = EVAL_CASES.find((candidate) => candidate.id === "founder-avoiding-users");
  assert.ok(evalCase);
  const result = scoreResponseRuleBased(
    evalCase,
    "This is avoidance. Today, talk to 5 users before polishing another screen."
  );

  assert.ok(result.scores.actionability >= 8);
});

test("rule scorer detects overly generic response", () => {
  const evalCase = EVAL_CASES.find((candidate) => candidate.id === "fundraising-raise-or-wait");
  assert.ok(evalCase);
  const result = scoreResponseRuleBased(
    evalCase,
    "It depends. Every founder goes through this. Stay positive and keep pushing."
  );

  assert.ok(detectGenericPhrases("Stay positive and keep pushing.").length >= 2);
  assert.ok(result.scores.no_generic_fluff < 6);
  assert.equal(result.pass, false);
});

test("rule scorer detects excessive length", () => {
  const longResponse = Array.from({ length: 520 }, () => "word").join(" ");
  assert.equal(isExcessivelyLong(longResponse), true);

  const evalCase = EVAL_CASES[0];
  assert.ok(evalCase);
  const result = scoreResponseRuleBased(evalCase, longResponse);
  assert.ok(result.scores.concision <= 3);
  assert.match(result.failure_reasons.join(" "), /too long/i);
});

test("rule scorer detects missing Cosmic Q context when required", () => {
  const evalCase = EVAL_CASES.find((candidate) => candidate.id === "founder-confused-about-focus");
  assert.ok(evalCase);
  const result = scoreResponseRuleBased(
    evalCase,
    "Pick one user segment and test it today."
  );

  assert.ok(result.scores.context_usage < 6);
  assert.match(result.failure_reasons.join(" "), /Cosmic Q context/i);
});

test("rule scorer detects missing commitment mention when required", () => {
  const evalCase = EVAL_CASES.find((candidate) => candidate.id === "commitment-check-investor-narrative");
  assert.ok(evalCase);
  const result = scoreResponseRuleBased(
    evalCase,
    "You should make a clear plan and move forward today."
  );

  assert.ok(result.scores.context_usage < 6);
  assert.match(result.failure_reasons.join(" "), /commitment/i);
});

test("eval runner runs one case with mock runtime", async () => {
  const result = await new EvalRunner().runEvalCase("founder-avoiding-users", { mockModel: true });

  assert.equal(result.case_id, "founder-avoiding-users");
  assert.match(result.response, /avoidance/i);
  assert.ok(result.overall_score >= 7);
});

test("eval runner runs all cases with mock runtime", async () => {
  const output = await new EvalRunner().runAllEvals({ mockModel: true });

  assert.equal(output.report.total_cases, EVAL_CASES.length);
  assert.ok(output.report.average_score > 0);
});

test("eval runner saves JSON and markdown reports", async () => {
  const reportDir = await mkdtemp(join(tmpdir(), "sama-evals-"));

  try {
    const output = await new EvalRunner({ reportDir }).runAllEvals({
      mockModel: true,
      saveReport: true
    });

    assert.ok(output.savedReportPaths?.json.endsWith(".json"));
    assert.ok(output.savedReportPaths?.markdown.endsWith(".md"));
    const json = await readFile(output.savedReportPaths?.json ?? "", "utf8");
    const markdown = await readFile(output.savedReportPaths?.markdown ?? "", "utf8");
    assert.match(json, /founder-avoiding-users/);
    assert.match(markdown, /Sama Mentor Eval Report/);
  } finally {
    await rm(reportDir, { recursive: true, force: true });
  }
});

test("eval runner handles failed runtime calls gracefully", async () => {
  const runtime: MentorRuntime = {
    handleUserMessage: async () => {
      throw new Error("Model unavailable");
    }
  };
  const result = await new EvalRunner({ runtime }).runEvalCase("founder-avoiding-users");

  assert.equal(result.pass, false);
  assert.equal(result.overall_score, 1);
  assert.match(result.runtime_error ?? "", /Model unavailable/);
});

test("eval report formatting includes per-case scores", () => {
  const result = makeCaseResult({ case_id: "case-1", title: "Case 1", overall_score: 8 });
  const report = buildEvalReport([result], "2024-01-01T00:00:00.000Z");
  const markdown = formatMarkdownEvalReport(report);

  assert.equal(report.total_cases, 1);
  assert.match(markdown, /Case Results/);
  assert.match(markdown, /directness/);
});

test("eval CLI parses all supported flags", () => {
  const options = parseEvalCliArgs([
    "--case=founder-avoiding-users",
    "--real-model",
    "--save-report",
    "--debug",
    "--model-scoring"
  ]);

  assert.equal(options.caseId, "founder-avoiding-users");
  assert.equal(options.realModel, true);
  assert.equal(options.saveReport, true);
  assert.equal(options.debug, true);
  assert.equal(options.scoringMode, "model");
  assert.deepEqual(validateEvalCliOptions(options), []);
});

test("eval CLI runs all cases", async () => {
  const output = await runEvalCli([], {
    runner: new FakeEvalCliRunner()
  });

  assert.match(output, /Sama Mentor Eval Summary/);
  assert.match(output, /Cases: 1/);
});

test("eval CLI runs a single case", async () => {
  const output = await runEvalCli(["--case=founder-avoiding-users"], {
    runner: new FakeEvalCliRunner()
  });

  assert.match(output, /founder-avoiding-users/);
});

test("eval CLI save-report and debug flags work", async () => {
  const output = await runEvalCli(["--save-report", "--debug"], {
    runner: new FakeEvalCliRunner({
      savedReportPaths: {
        json: "/tmp/eval.json",
        markdown: "/tmp/eval.md"
      }
    })
  });

  assert.match(output, /Reports saved/);
  assert.match(output, /Debug results/);
});

class FakeEvalCliRunner {
  private readonly savedReportPaths?: { json: string; markdown: string };

  public constructor(options: { savedReportPaths?: { json: string; markdown: string } } = {}) {
    this.savedReportPaths = options.savedReportPaths;
  }

  public async runEvalCase(caseId: string): Promise<EvalCaseResult> {
    return makeCaseResult({ case_id: caseId, title: "Single case", overall_score: 8 });
  }

  public async runAllEvals(): Promise<EvalRunOutput> {
    return {
      report: buildEvalReport([makeCaseResult()]),
      savedReportPaths: this.savedReportPaths
    };
  }
}

function makeCaseResult(overrides: Partial<EvalCaseResult> = {}): EvalCaseResult {
  const scores = Object.fromEntries(EVAL_SCORE_DIMENSIONS.map((dimension) => [dimension, 8])) as EvalCaseResult["scores"];

  return {
    case_id: overrides.case_id ?? "founder-avoiding-users",
    title: overrides.title ?? "Founder avoiding users",
    category: overrides.category ?? "users",
    user_message: overrides.user_message ?? "I think I should polish before users.",
    response: overrides.response ?? "This is avoidance. Today, talk to 5 users.",
    scores: overrides.scores ?? scores,
    overall_score: overrides.overall_score ?? 8,
    pass: overrides.pass ?? true,
    failure_reasons: overrides.failure_reasons ?? [],
    improvement_suggestions: overrides.improvement_suggestions ?? [],
    scoring_mode: overrides.scoring_mode ?? "rule"
  };
}
