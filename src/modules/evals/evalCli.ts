import { EVAL_CASES } from "./evalCases";
import { buildEvalReport, formatEvalConsoleSummary, saveEvalReport } from "./evalReport";
import { EvalRunner } from "./evalRunner";
import type { EvalCaseResult, EvalRunOutput, EvalScoringMode, RunEvalOptions } from "./evalTypes";

export interface EvalCliOptions {
  caseId?: string;
  realModel: boolean;
  mockModel: boolean;
  saveReport: boolean;
  debug: boolean;
  scoringMode: EvalScoringMode;
}

export interface EvalCliRunner {
  runEvalCase(caseId: string, options: RunEvalOptions): Promise<EvalCaseResult>;
  runAllEvals(options: RunEvalOptions): Promise<EvalRunOutput>;
}

export interface RunEvalCliOptions {
  runner?: EvalCliRunner;
}

export function parseEvalCliArgs(args: string[]): EvalCliOptions {
  const options: EvalCliOptions = {
    realModel: false,
    mockModel: false,
    saveReport: false,
    debug: false,
    scoringMode: "rule"
  };

  for (const arg of args) {
    if (arg === "--real-model") {
      options.realModel = true;
      continue;
    }

    if (arg === "--mock-model") {
      options.mockModel = true;
      continue;
    }

    if (arg === "--save-report") {
      options.saveReport = true;
      continue;
    }

    if (arg === "--debug") {
      options.debug = true;
      continue;
    }

    if (arg === "--model-scoring") {
      options.scoringMode = "model";
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--case") {
      options.caseId = value;
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateEvalCliOptions(options: EvalCliOptions): string[] {
  const errors: string[] = [];

  if (options.caseId && !EVAL_CASES.some((evalCase) => evalCase.id === options.caseId)) {
    errors.push(`Unknown --case "${options.caseId}".`);
  }

  if (options.realModel && options.mockModel) {
    errors.push("--real-model and --mock-model cannot both be used.");
  }

  if (options.scoringMode === "model" && !options.realModel) {
    errors.push("--model-scoring requires --real-model.");
  }

  return errors;
}

export async function runEvalCli(args: string[], options: RunEvalCliOptions = {}): Promise<string> {
  const cliOptions = parseEvalCliArgs(args);
  const errors = validateEvalCliOptions(cliOptions);

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  const runner = options.runner ?? new EvalRunner();
  const runOptions: RunEvalOptions = {
    useRealModel: cliOptions.realModel,
    mockModel: cliOptions.mockModel,
    saveReport: cliOptions.saveReport,
    debug: cliOptions.debug,
    scoringMode: cliOptions.scoringMode
  };

  if (cliOptions.caseId) {
    const result = await runner.runEvalCase(cliOptions.caseId, runOptions);
    const report = buildEvalReport([result]);
    const reportPaths = cliOptions.saveReport && !result.report_paths
      ? await saveEvalReport(report)
      : result.report_paths;
    return formatEvalCliOutput(report, reportPaths, cliOptions.debug);
  }

  const output = await runner.runAllEvals(runOptions);
  return formatEvalCliOutput(output.report, output.savedReportPaths, cliOptions.debug);
}

export function formatEvalCliOutput(
  report: ReturnType<typeof buildEvalReport>,
  reportPaths?: { json: string; markdown: string },
  debug = false
): string {
  const lines = [formatEvalConsoleSummary(report)];

  if (reportPaths) {
    lines.push("", "Reports saved:", `- JSON: ${reportPaths.json}`, `- Markdown: ${reportPaths.markdown}`);
  }

  if (debug) {
    lines.push("", "Debug results:", JSON.stringify(report.results, null, 2));
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  try {
    const output = await runEvalCli(process.argv.slice(2));
    console.log(output);
  } catch (error) {
    console.log("Usage: npm run eval -- [--case=<case-id>] [--real-model] [--save-report] [--debug]");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
