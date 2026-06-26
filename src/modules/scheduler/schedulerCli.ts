import { createDefaultSchedulerService } from "./schedulerService";
import {
  SchedulerValidationError,
  SCHEDULER_JOB_TYPES,
  type SchedulerAllDueResult,
  type SchedulerCliJobType,
  type SchedulerJobResult,
  type SchedulerJobType
} from "./schedulerTypes";

export interface SchedulerCliOptions {
  job?: SchedulerCliJobType;
  dryRun: boolean;
  debug: boolean;
}

export interface RunSchedulerCliOptions {
  service?: {
    runJob(input: { job: SchedulerJobType; dryRun?: boolean; debug?: boolean }): Promise<SchedulerJobResult>;
    runAllDue(input?: { dryRun?: boolean; debug?: boolean }): Promise<SchedulerAllDueResult>;
  };
}

export function parseSchedulerCliArgs(args: string[]): SchedulerCliOptions {
  const options: SchedulerCliOptions = {
    dryRun: false,
    debug: false
  };

  for (const arg of args) {
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--debug") {
      options.debug = true;
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--job") {
      options.job = value as SchedulerCliJobType;
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validateSchedulerCliOptions(options: SchedulerCliOptions): string[] {
  const errors: string[] = [];

  if (!options.job) {
    errors.push("--job is required.");
  } else if (options.job !== "all_due" && !(SCHEDULER_JOB_TYPES as readonly string[]).includes(options.job)) {
    errors.push(`Unsupported --job "${options.job}".`);
  }

  return errors;
}

export async function runSchedulerCli(args: string[], options: RunSchedulerCliOptions = {}): Promise<string> {
  const cliOptions = parseSchedulerCliArgs(args);
  const errors = validateSchedulerCliOptions(cliOptions);

  if (errors.length > 0) {
    throw new SchedulerValidationError(errors.join("\n"));
  }

  const service = options.service ?? createDefaultSchedulerService();

  if (cliOptions.job === "all_due") {
    const result = await service.runAllDue({
      dryRun: cliOptions.dryRun,
      debug: cliOptions.debug
    });
    return formatAllDueSchedulerCliOutput(result, cliOptions.debug);
  }

  const result = await service.runJob({
    job: cliOptions.job as SchedulerJobType,
    dryRun: cliOptions.dryRun,
    debug: cliOptions.debug
  });
  return formatSchedulerJobCliOutput(result, cliOptions.debug);
}

export function formatSchedulerJobCliOutput(result: SchedulerJobResult, debug = false): string {
  const lines = [
    `Job: ${result.job}`,
    `Status: ${result.status}`,
    `Dry run: ${result.dryRun}`,
    `Reason: ${result.reason ?? "none"}`
  ];

  if (result.proactive_result) {
    lines.push(
      `Event type: ${result.proactive_result.event_type}`,
      `Conversation: ${result.proactive_result.conversation_id ?? "not saved"}`,
      `Assistant message: ${result.proactive_result.assistant_message_id ?? "not saved"}`,
      "",
      result.proactive_result.message
    );
  }

  if (debug) {
    lines.push("", "Debug info:", JSON.stringify(result.debug_info ?? result.proactive_result?.debug_info ?? {}, null, 2));
  }

  return lines.join("\n");
}

export function formatAllDueSchedulerCliOutput(result: SchedulerAllDueResult, debug = false): string {
  const lines = [
    `Checked at: ${result.checked_at}`,
    `Timezone: ${result.timezone}`,
    `Due jobs: ${result.due_jobs.join(", ") || "none"}`,
    ""
  ];

  for (const jobResult of result.results) {
    lines.push(formatSchedulerJobCliOutput(jobResult, debug), "");
  }

  return lines.join("\n").trimEnd();
}

async function main(): Promise<void> {
  try {
    const output = await runSchedulerCli(process.argv.slice(2));
    console.log(output);
  } catch (error) {
    console.log("Usage: npm run scheduler:run -- --job=morning_checkin|evening_review|weekly_review|commitment_check|all_due [--dry-run] [--debug]");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main();
}
