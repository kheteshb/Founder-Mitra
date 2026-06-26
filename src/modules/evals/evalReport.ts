import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import {
  EVAL_SCORE_DIMENSIONS,
  type EvalCaseResult,
  type EvalReport,
  type EvalSavedReportPaths,
  type EvalScores
} from "./evalTypes";

const DEFAULT_REPORT_LIMIT = 3;

export function buildEvalReport(results: EvalCaseResult[], generatedAt = new Date().toISOString()): EvalReport {
  const sortedByScore = [...results].sort((left, right) => left.overall_score - right.overall_score);

  return {
    generated_at: generatedAt,
    total_cases: results.length,
    passed_count: results.filter((result) => result.pass).length,
    failed_count: results.filter((result) => !result.pass).length,
    average_score: average(results.map((result) => result.overall_score)),
    average_scores_by_dimension: averageScoresByDimension(results),
    weakest_cases: sortedByScore.slice(0, DEFAULT_REPORT_LIMIT).map(summarizeCase),
    strongest_cases: sortedByScore.slice(-DEFAULT_REPORT_LIMIT).reverse().map(summarizeCase),
    results
  };
}

export async function saveEvalReport(
  report: EvalReport,
  options: {
    reportDir?: string;
    timestamp?: string;
  } = {}
): Promise<EvalSavedReportPaths> {
  const timestamp = sanitizeTimestamp(options.timestamp ?? report.generated_at);
  const reportDir = resolve(options.reportDir ?? join(process.cwd(), "reports", "evals"));
  await mkdir(reportDir, { recursive: true });

  const jsonPath = join(reportDir, `eval-report-${timestamp}.json`);
  const markdownPath = join(reportDir, `eval-report-${timestamp}.md`);

  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(markdownPath, formatMarkdownEvalReport(report), "utf8");

  return {
    json: jsonPath,
    markdown: markdownPath
  };
}

export function formatEvalConsoleSummary(report: EvalReport): string {
  const lines = [
    "Sama Mentor Eval Summary",
    `Cases: ${report.total_cases}`,
    `Passed: ${report.passed_count}`,
    `Failed: ${report.failed_count}`,
    `Average score: ${report.average_score}/10`,
    "",
    "Average scores:",
    ...EVAL_SCORE_DIMENSIONS.map((dimension) => `- ${dimension}: ${report.average_scores_by_dimension[dimension]}/10`),
    "",
    "Weakest cases:",
    ...formatCaseRows(report.weakest_cases),
    "",
    "Failed cases:",
    ...formatCaseRows(report.results.filter((result) => !result.pass).map(summarizeCase))
  ];

  return lines.join("\n");
}

export function formatMarkdownEvalReport(report: EvalReport): string {
  const lines = [
    "# Sama Mentor Eval Report",
    "",
    `Generated: ${report.generated_at}`,
    "",
    "## Summary",
    "",
    `- Total cases: ${report.total_cases}`,
    `- Passed: ${report.passed_count}`,
    `- Failed: ${report.failed_count}`,
    `- Average score: ${report.average_score}/10`,
    "",
    "## Average Scores",
    "",
    "| Dimension | Score |",
    "| --- | ---: |",
    ...EVAL_SCORE_DIMENSIONS.map((dimension) => `| ${dimension} | ${report.average_scores_by_dimension[dimension]} |`),
    "",
    "## Weakest Cases",
    "",
    ...report.weakest_cases.map((result) => `- ${result.case_id}: ${result.title} (${result.overall_score}/10)`),
    "",
    "## Case Results"
  ];

  for (const result of report.results) {
    lines.push(
      "",
      `### ${result.case_id}: ${result.title}`,
      "",
      `- Category: ${result.category}`,
      `- Overall score: ${result.overall_score}/10`,
      `- Pass: ${result.pass}`,
      `- Scoring mode: ${result.scoring_mode}`,
      "",
      "Response:",
      "",
      "```text",
      result.response || "(no response)",
      "```",
      "",
      "Scores:",
      "",
      ...EVAL_SCORE_DIMENSIONS.map((dimension) => `- ${dimension}: ${result.scores[dimension]}/10`)
    );

    if (result.failure_reasons.length > 0) {
      lines.push("", "Failure reasons:", "", ...result.failure_reasons.map((reason) => `- ${reason}`));
    }

    if (result.improvement_suggestions.length > 0) {
      lines.push("", "Improvement suggestions:", "", ...result.improvement_suggestions.map((suggestion) => `- ${suggestion}`));
    }

    if (result.runtime_error) {
      lines.push("", `Runtime error: ${result.runtime_error}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

function averageScoresByDimension(results: EvalCaseResult[]): EvalScores {
  return Object.fromEntries(EVAL_SCORE_DIMENSIONS.map((dimension) => [
    dimension,
    average(results.map((result) => result.scores[dimension]))
  ])) as EvalScores;
}

function average(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function summarizeCase(result: EvalCaseResult): EvalReport["weakest_cases"][number] {
  return {
    case_id: result.case_id,
    title: result.title,
    overall_score: result.overall_score
  };
}

function formatCaseRows(cases: Array<{ case_id: string; title: string; overall_score: number }>): string[] {
  if (cases.length === 0) {
    return ["- none"];
  }

  return cases.map((result) => `- ${result.case_id}: ${result.title} (${result.overall_score}/10)`);
}

function sanitizeTimestamp(timestamp: string): string {
  return timestamp.replace(/[:.]/gu, "-");
}
