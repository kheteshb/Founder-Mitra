import { createDefaultSchedulerService } from "./schedulerService";
import type {
  RunAllDueSchedulerInput,
  RunSchedulerJobInput,
  SchedulerAllDueResult,
  SchedulerJobResult
} from "./schedulerTypes";

export async function runSchedulerJobWithDatabase(input: RunSchedulerJobInput): Promise<SchedulerJobResult> {
  return createDefaultSchedulerService().runJob(input);
}

export async function runAllDueSchedulerJobsWithDatabase(
  input: RunAllDueSchedulerInput = {}
): Promise<SchedulerAllDueResult> {
  return createDefaultSchedulerService().runAllDue(input);
}
