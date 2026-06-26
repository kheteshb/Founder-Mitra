import { SamaMentorError } from "../../core/errors";
import type { Commitment } from "../../db/repositories/commitments";
import type { Message } from "../../db/repositories/conversations";
import type { Queryable } from "../../db/repositories/types";
import type { GenerateProactiveMessageOutput, ProactiveEngineService, ProactiveEventType } from "../proactive";

export const SCHEDULER_JOB_TYPES = [
  "morning_checkin",
  "evening_review",
  "weekly_review",
  "commitment_check",
  "product_focus_push",
  "fundraising_followup",
  "strategic_drift_warning"
] as const;

export type SchedulerJobType = typeof SCHEDULER_JOB_TYPES[number];

export type SchedulerCliJobType = SchedulerJobType | "all_due";

export type SchedulerJobStatus = "generated" | "skipped" | "failed";

export interface SchedulerConfig {
  timezone: string;
  enableProactiveScheduler: boolean;
  morningCheckinTime: string;
  eveningReviewTime: string;
  weeklyReviewDay: WeekdayName;
  weeklyReviewTime: string;
  enableMorningCheckin: boolean;
  enableEveningReview: boolean;
  enableWeeklyReview: boolean;
  enableCommitmentCheck: boolean;
  enableProductFocusPush: boolean;
  enableFundraisingFollowup: boolean;
  enableStrategicDriftWarning: boolean;
}

export type WeekdayName =
  | "Sunday"
  | "Monday"
  | "Tuesday"
  | "Wednesday"
  | "Thursday"
  | "Friday"
  | "Saturday";

export interface RunSchedulerJobInput {
  job: SchedulerJobType;
  dryRun?: boolean;
  debug?: boolean;
}

export interface RunAllDueSchedulerInput {
  dryRun?: boolean;
  debug?: boolean;
}

export interface SchedulerJobResult {
  job: SchedulerJobType;
  status: SchedulerJobStatus;
  reason?: string;
  proactive_result?: GenerateProactiveMessageOutput;
  dryRun: boolean;
  debug_info?: unknown;
}

export interface SchedulerAllDueResult {
  checked_at: string;
  timezone: string;
  due_jobs: SchedulerJobType[];
  results: SchedulerJobResult[];
}

export interface SchedulerRepository {
  listRecentProactiveMessages(db: Queryable, eventType: string, since: Date): Promise<Message[]>;
  listOpenCommitments(db: Queryable): Promise<Commitment[]>;
}

export type SchedulerProactiveService = Pick<ProactiveEngineService, "generateProactiveMessage">;

export interface SchedulerJobDefinition {
  job: SchedulerJobType;
  eventType?: ProactiveEventType;
  defaultEnabled: boolean;
  dedupeWindow: "local_day" | "local_week" | "rolling_48h";
}

export class SchedulerValidationError extends SamaMentorError {
  public constructor(message: string) {
    super(message, { code: "SCHEDULER_VALIDATION_ERROR" });
  }
}
