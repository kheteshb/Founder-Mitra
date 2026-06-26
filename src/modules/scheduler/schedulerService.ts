import { getDatabasePool } from "../../db/client";
import { listOpenCommitments, type Commitment } from "../../db/repositories/commitments";
import { listRecentProactiveMessages } from "../../db/repositories/conversations";
import type { Message } from "../../db/repositories/conversations";
import type { JsonObject, Queryable } from "../../db/repositories/types";
import { createModelProvider } from "../models";
import { createDefaultProactiveEngine, ProactiveEngineService, type ProactiveEventType } from "../proactive";
import { ProactiveContextBuilder } from "../proactive/proactiveContextBuilder";
import {
  DEFAULT_SCHEDULER_CONFIG,
  isJobDueNow,
  loadSchedulerConfig,
  startOfLocalDay,
  startOfLocalWeek
} from "./schedulerConfig";
import {
  SCHEDULER_JOB_TYPES,
  SchedulerValidationError,
  type RunAllDueSchedulerInput,
  type RunSchedulerJobInput,
  type SchedulerAllDueResult,
  type SchedulerConfig,
  type SchedulerJobResult,
  type SchedulerJobType,
  type SchedulerProactiveService,
  type SchedulerRepository
} from "./schedulerTypes";

export interface SchedulerServiceOptions {
  db: Queryable;
  config?: SchedulerConfig;
  proactiveService?: SchedulerProactiveService;
  repository?: SchedulerRepository;
  now?: () => Date;
}

const defaultRepository: SchedulerRepository = {
  listRecentProactiveMessages,
  listOpenCommitments
};

export class SchedulerService {
  private readonly db: Queryable;

  private readonly config: SchedulerConfig;

  private readonly proactiveService: SchedulerProactiveService;

  private readonly repository: SchedulerRepository;

  private readonly now: () => Date;

  public constructor(options: SchedulerServiceOptions) {
    this.db = options.db;
    this.config = options.config ?? loadSchedulerConfig();
    this.proactiveService = options.proactiveService ?? createDefaultProactiveEngine();
    this.repository = options.repository ?? defaultRepository;
    this.now = options.now ?? (() => new Date());
  }

  public async runJob(input: RunSchedulerJobInput): Promise<SchedulerJobResult> {
    validateSchedulerJob(input.job);
    const dryRun = Boolean(input.dryRun);

    try {
      if (input.job === "commitment_check") {
        return await this.runCommitmentCheck({ dryRun, debug: input.debug });
      }

      const eventType = eventTypeForJob(input.job);
      const duplicate = await this.findDuplicate(eventType, input.job);

      if (duplicate) {
        return {
          job: input.job,
          status: "skipped",
          reason: `A ${eventType} proactive message already exists in the dedupe window.`,
          dryRun,
          debug_info: input.debug ? { duplicate_message_id: duplicate.id, duplicate_created_at: duplicate.createdAt } : undefined
        };
      }

      const proactiveResult = await this.proactiveService.generateProactiveMessage({
        event_type: eventType,
        dryRun,
        debug: input.debug,
        metadataJson: buildSchedulerMetadata(input.job, [])
      });

      return {
        job: input.job,
        status: "generated",
        proactive_result: proactiveResult,
        dryRun,
        debug_info: input.debug ? { event_type: eventType } : undefined
      };
    } catch (error) {
      return {
        job: input.job,
        status: "failed",
        reason: error instanceof Error ? error.message : "Scheduler job failed for an unknown reason.",
        dryRun,
        debug_info: input.debug ? { error } : undefined
      };
    }
  }

  public async runAllDue(input: RunAllDueSchedulerInput = {}): Promise<SchedulerAllDueResult> {
    const now = this.now();
    const dueJobs = SCHEDULER_JOB_TYPES.filter((job) => isJobDueNow(job, this.config, now));
    const results: SchedulerJobResult[] = [];

    for (const job of dueJobs) {
      results.push(await this.runJob({
        job,
        dryRun: input.dryRun,
        debug: input.debug
      }));
    }

    return {
      checked_at: now.toISOString(),
      timezone: this.config.timezone,
      due_jobs: dueJobs,
      results
    };
  }

  private async runCommitmentCheck(input: {
    dryRun: boolean;
    debug?: boolean;
  }): Promise<SchedulerJobResult> {
    const commitments = await this.repository.listOpenCommitments(this.db);
    const dueCommitments = commitments.filter((commitment) => isCommitmentDueForCheck(commitment, this.now()));

    if (dueCommitments.length === 0) {
      return {
        job: "commitment_check",
        status: "skipped",
        reason: "No open commitments are overdue or due within the next 24 hours.",
        dryRun: input.dryRun,
        debug_info: input.debug ? { open_commitment_count: commitments.length } : undefined
      };
    }

    const duplicate = await this.findDuplicate("missed_commitment", "commitment_check", dueCommitments);

    if (duplicate) {
      return {
        job: "commitment_check",
        status: "skipped",
        reason: "A missed_commitment proactive message already exists for these commitments today.",
        dryRun: input.dryRun,
        debug_info: input.debug
          ? {
            duplicate_message_id: duplicate.id,
            commitment_ids: dueCommitments.map((commitment) => commitment.id)
          }
          : undefined
      };
    }

    const proactiveResult = await this.proactiveService.generateProactiveMessage({
      event_type: "missed_commitment",
      dryRun: input.dryRun,
      debug: input.debug,
      metadataJson: buildSchedulerMetadata("commitment_check", dueCommitments)
    });

    return {
      job: "commitment_check",
      status: "generated",
      proactive_result: proactiveResult,
      dryRun: input.dryRun,
      debug_info: input.debug
        ? {
          due_commitments: dueCommitments.map((commitment) => ({
            id: commitment.id,
            title: commitment.title,
            due_at: commitment.dueAt?.toISOString() ?? null
          }))
        }
        : undefined
    };
  }

  private async findDuplicate(
    eventType: ProactiveEventType,
    job: SchedulerJobType,
    commitments: Commitment[] = []
  ): Promise<Message | undefined> {
    const recentMessages = await this.repository.listRecentProactiveMessages(
      this.db,
      eventType,
      dedupeSince(job, this.now(), this.config)
    );

    if (recentMessages.length === 0) {
      return undefined;
    }

    if (job !== "commitment_check") {
      return recentMessages[0];
    }

    const commitmentIds = new Set(commitments.map((commitment) => commitment.id));

    if (commitmentIds.size === 0) {
      return recentMessages[0];
    }

    return recentMessages.find((message) => {
      const scheduledIds = extractSchedulerCommitmentIds(message.metadataJson);
      return scheduledIds.length === 0 || scheduledIds.some((id) => commitmentIds.has(id));
    });
  }
}

export function createDefaultSchedulerService(): SchedulerService {
  const db = getDatabasePool();
  return new SchedulerService({
    db,
    config: loadSchedulerConfig(),
    proactiveService: new ProactiveEngineService({
      db,
      modelProvider: createModelProvider(),
      contextBuilder: new ProactiveContextBuilder({ db })
    })
  });
}

export function validateSchedulerJob(job: string): asserts job is SchedulerJobType {
  if ((SCHEDULER_JOB_TYPES as readonly string[]).includes(job)) {
    return;
  }

  throw new SchedulerValidationError(`Unsupported scheduler job "${job}".`);
}

export function eventTypeForJob(job: Exclude<SchedulerJobType, "commitment_check">): ProactiveEventType {
  return job;
}

export function dedupeSince(job: SchedulerJobType, now: Date, config: SchedulerConfig = DEFAULT_SCHEDULER_CONFIG): Date {
  if (job === "weekly_review" || job === "fundraising_followup") {
    return startOfLocalWeek(now, config.timezone);
  }

  if (job === "product_focus_push") {
    return new Date(now.getTime() - 48 * 60 * 60 * 1000);
  }

  return startOfLocalDay(now, config.timezone);
}

function isCommitmentDueForCheck(commitment: Commitment, now: Date): boolean {
  if (commitment.status !== "open" || !commitment.dueAt) {
    return false;
  }

  return commitment.dueAt.getTime() <= now.getTime() + 24 * 60 * 60 * 1000;
}

function buildSchedulerMetadata(job: SchedulerJobType, commitments: Commitment[]): JsonObject {
  return {
    scheduler: {
      job,
      commitment_ids: commitments.map((commitment) => commitment.id),
      generated_by: "proactive_scheduler"
    }
  };
}

function extractSchedulerCommitmentIds(metadataJson: JsonObject): string[] {
  const scheduler = metadataJson.scheduler;

  if (!scheduler || typeof scheduler !== "object" || Array.isArray(scheduler)) {
    return [];
  }

  const commitmentIds = (scheduler as { commitment_ids?: unknown }).commitment_ids;

  if (!Array.isArray(commitmentIds)) {
    return [];
  }

  return commitmentIds.filter((value): value is string => typeof value === "string");
}
