import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";

import { createApp } from "../src/app";
import type { Commitment, Message, Queryable } from "../src/db";
import type { GenerateProactiveMessageOutput, ProactiveEventType } from "../src/modules/proactive";
import {
  DEFAULT_SCHEDULER_CONFIG,
  SchedulerService,
  dedupeSince,
  formatSchedulerJobCliOutput,
  loadSchedulerConfig,
  parseSchedulerCliArgs,
  runSchedulerCli,
  validateSchedulerCliOptions,
  type SchedulerAllDueResult,
  type SchedulerConfig,
  type SchedulerJobResult,
  type SchedulerJobType,
  type SchedulerRepository
} from "../src/modules/scheduler";

const fakeDb = {} as Queryable;

test("scheduler config loads defaults", () => {
  const config = loadSchedulerConfig({ env: {} });

  assert.equal(config.timezone, "Asia/Kolkata");
  assert.equal(config.enableProactiveScheduler, false);
  assert.equal(config.morningCheckinTime, "09:00");
  assert.equal(config.eveningReviewTime, "21:00");
  assert.equal(config.weeklyReviewDay, "Sunday");
  assert.equal(config.weeklyReviewTime, "20:00");
});

test("scheduler config env overrides work", () => {
  const config = loadSchedulerConfig({
    env: {
      SAMA_TIMEZONE: "UTC",
      ENABLE_PROACTIVE_SCHEDULER: "true",
      MORNING_CHECKIN_TIME: "08:30",
      EVENING_REVIEW_TIME: "20:45",
      WEEKLY_REVIEW_DAY: "Monday",
      WEEKLY_REVIEW_TIME: "19:15",
      ENABLE_MORNING_CHECKIN: "false"
    } as NodeJS.ProcessEnv
  });

  assert.equal(config.timezone, "UTC");
  assert.equal(config.enableProactiveScheduler, true);
  assert.equal(config.morningCheckinTime, "08:30");
  assert.equal(config.eveningReviewTime, "20:45");
  assert.equal(config.weeklyReviewDay, "Monday");
  assert.equal(config.weeklyReviewTime, "19:15");
  assert.equal(config.enableMorningCheckin, false);
});

test("duplicate protection skips morning_checkin if already generated today", async () => {
  const now = new Date("2024-01-10T10:00:00Z");
  const repository = new FakeSchedulerRepository({
    messages: [makeMessage({
      id: "message-today",
      createdAt: new Date("2024-01-10T09:00:00Z"),
      metadataJson: { proactive: true, event_type: "morning_checkin" }
    })]
  });
  const service = makeSchedulerService({ repository, now });

  const result = await service.runJob({ job: "morning_checkin" });

  assert.equal(result.status, "skipped");
  assert.equal(repository.lastRecentSince?.toISOString(), "2024-01-10T00:00:00.000Z");
});

test("duplicate protection allows morning_checkin on the next day", async () => {
  const repository = new FakeSchedulerRepository({
    messages: [makeMessage({
      id: "message-yesterday",
      createdAt: new Date("2024-01-09T09:00:00Z"),
      metadataJson: { proactive: true, event_type: "morning_checkin" }
    })]
  });
  const proactiveService = new FakeProactiveService();
  const service = makeSchedulerService({
    repository,
    proactiveService,
    now: new Date("2024-01-10T10:00:00Z")
  });

  const result = await service.runJob({ job: "morning_checkin" });

  assert.equal(result.status, "generated");
  assert.equal(proactiveService.calls[0]?.event_type, "morning_checkin");
});

test("duplicate protection skips weekly_review if already generated this week", async () => {
  const now = new Date("2024-01-10T10:00:00Z");
  const repository = new FakeSchedulerRepository({
    messages: [makeMessage({
      id: "weekly",
      createdAt: new Date("2024-01-07T20:30:00Z"),
      metadataJson: { proactive: true, event_type: "weekly_review" }
    })]
  });
  const service = makeSchedulerService({ repository, now });

  const result = await service.runJob({ job: "weekly_review" });

  assert.equal(result.status, "skipped");
  assert.equal(dedupeSince("weekly_review", now, makeConfig()).toISOString(), "2024-01-07T00:00:00.000Z");
});

test("scheduler service runs morning, evening, and weekly jobs", async () => {
  const proactiveService = new FakeProactiveService();
  const service = makeSchedulerService({ proactiveService });

  assert.equal((await service.runJob({ job: "morning_checkin" })).status, "generated");
  assert.equal((await service.runJob({ job: "evening_review" })).status, "generated");
  assert.equal((await service.runJob({ job: "weekly_review" })).status, "generated");
  assert.deepEqual(proactiveService.calls.map((call) => call.event_type), [
    "morning_checkin",
    "evening_review",
    "weekly_review"
  ]);
});

test("scheduler dry-run passes dryRun to proactive service", async () => {
  const proactiveService = new FakeProactiveService();
  const service = makeSchedulerService({ proactiveService });

  const result = await service.runJob({ job: "morning_checkin", dryRun: true });

  assert.equal(result.status, "generated");
  assert.equal(result.proactive_result?.dryRun, true);
  assert.equal(result.proactive_result?.assistant_message_id, undefined);
});

test("scheduler returns skipped when duplicate exists", async () => {
  const service = makeSchedulerService({
    repository: new FakeSchedulerRepository({
      messages: [makeMessage({ metadataJson: { proactive: true, event_type: "evening_review" } })]
    })
  });

  const result = await service.runJob({ job: "evening_review" });

  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /dedupe window/);
});

test("scheduler handles proactive engine failure safely", async () => {
  const service = makeSchedulerService({
    proactiveService: new FakeProactiveService({ fail: true })
  });

  const result = await service.runJob({ job: "morning_checkin", debug: true });

  assert.equal(result.status, "failed");
  assert.match(result.reason ?? "", /Proactive failed/);
});

test("commitment_check skips when no open due commitments exist", async () => {
  const service = makeSchedulerService({
    repository: new FakeSchedulerRepository({
      commitments: [makeCommitment({ dueAt: new Date("2024-01-15T00:00:00Z") })]
    }),
    now: new Date("2024-01-10T00:00:00Z")
  });

  const result = await service.runJob({ job: "commitment_check" });

  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /No open commitments/);
});

test("commitment_check generates missed_commitment when overdue commitment exists", async () => {
  const proactiveService = new FakeProactiveService();
  const service = makeSchedulerService({
    proactiveService,
    repository: new FakeSchedulerRepository({
      commitments: [makeCommitment({ id: "commitment-overdue", dueAt: new Date("2024-01-09T00:00:00Z") })]
    }),
    now: new Date("2024-01-10T00:00:00Z")
  });

  const result = await service.runJob({ job: "commitment_check", debug: true });

  assert.equal(result.status, "generated");
  assert.equal(proactiveService.calls[0]?.event_type, "missed_commitment");
  assert.deepEqual(
    (proactiveService.calls[0]?.metadataJson?.scheduler as { commitment_ids?: string[] }).commitment_ids,
    ["commitment-overdue"]
  );
});

test("commitment_check does not duplicate same-day missed commitment", async () => {
  const service = makeSchedulerService({
    repository: new FakeSchedulerRepository({
      commitments: [makeCommitment({ id: "commitment-overdue", dueAt: new Date("2024-01-09T00:00:00Z") })],
      messages: [makeMessage({
        metadataJson: {
          proactive: true,
          event_type: "missed_commitment",
          scheduler: {
            job: "commitment_check",
            commitment_ids: ["commitment-overdue"]
          }
        }
      })]
    }),
    now: new Date("2024-01-10T00:00:00Z")
  });

  const result = await service.runJob({ job: "commitment_check" });

  assert.equal(result.status, "skipped");
  assert.match(result.reason ?? "", /already exists/);
});

test("scheduler CLI rejects invalid job and parses dry-run/debug", () => {
  assert.match(validateSchedulerCliOptions(parseSchedulerCliArgs(["--job=nope"])).join(" "), /Unsupported/);

  const options = parseSchedulerCliArgs(["--job=commitment_check", "--dry-run", "--debug"]);
  assert.deepEqual(validateSchedulerCliOptions(options), []);
  assert.equal(options.job, "commitment_check");
  assert.equal(options.dryRun, true);
  assert.equal(options.debug, true);
});

test("scheduler CLI runs dry-run job", async () => {
  const output = await runSchedulerCli(["--job=morning_checkin", "--dry-run"], {
    service: new FakeSchedulerCliService()
  });

  assert.match(output, /Job: morning_checkin/);
  assert.match(output, /Dry run: true/);
});

test("scheduler CLI runs all_due and debug output", async () => {
  const output = await runSchedulerCli(["--job=all_due", "--debug"], {
    service: new FakeSchedulerCliService()
  });

  assert.match(output, /Due jobs: morning_checkin/);
  assert.match(output, /Debug info/);
});

test("scheduler API endpoint runs job and rejects invalid job", async () => {
  const server = createApp({
    db: fakeDb,
    schedulerService: new FakeSchedulerCliService()
  });
  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${address.port}`;
    const okResponse = await fetch(`${base}/api/scheduler/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ job: "morning_checkin", dryRun: true })
    });
    const okBody = await okResponse.json();

    assert.equal(okResponse.status, 200);
    assert.equal(okBody.job, "morning_checkin");

    const badResponse = await fetch(`${base}/api/scheduler/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ job: "nope" })
    });
    const badBody = await badResponse.json();

    assert.equal(badResponse.status, 400);
    assert.equal(badBody.error, "bad_request");
  } finally {
    await close(server);
  }
});

function makeSchedulerService(options: {
  repository?: SchedulerRepository;
  proactiveService?: FakeProactiveService;
  now?: Date;
  config?: SchedulerConfig;
} = {}): SchedulerService {
  return new SchedulerService({
    db: fakeDb,
    config: options.config ?? makeConfig(),
    repository: options.repository ?? new FakeSchedulerRepository(),
    proactiveService: options.proactiveService ?? new FakeProactiveService(),
    now: () => options.now ?? new Date("2024-01-10T10:00:00Z")
  });
}

function makeConfig(overrides: Partial<SchedulerConfig> = {}): SchedulerConfig {
  return {
    ...DEFAULT_SCHEDULER_CONFIG,
    timezone: "UTC",
    enableProactiveScheduler: true,
    ...overrides
  };
}

class FakeSchedulerRepository implements SchedulerRepository {
  private readonly messages: Message[];

  private readonly commitments: Commitment[];

  public lastRecentSince?: Date;

  public constructor(options: {
    messages?: Message[];
    commitments?: Commitment[];
  } = {}) {
    this.messages = options.messages ?? [];
    this.commitments = options.commitments ?? [];
  }

  public async listRecentProactiveMessages(_db: Queryable, eventType: string, since: Date): Promise<Message[]> {
    this.lastRecentSince = since;
    return this.messages.filter((message) => (
      message.createdAt.getTime() >= since.getTime() &&
      message.metadataJson.event_type === eventType &&
      message.metadataJson.proactive === true
    ));
  }

  public async listOpenCommitments(): Promise<Commitment[]> {
    return this.commitments.filter((commitment) => commitment.status === "open");
  }
}

class FakeProactiveService {
  public readonly calls: Array<{
    event_type: ProactiveEventType;
    dryRun?: boolean;
    debug?: boolean;
    metadataJson?: Record<string, unknown>;
  }> = [];

  private readonly fail: boolean;

  public constructor(options: { fail?: boolean } = {}) {
    this.fail = Boolean(options.fail);
  }

  public async generateProactiveMessage(input: {
    event_type: ProactiveEventType;
    dryRun?: boolean;
    debug?: boolean;
    metadataJson?: Record<string, unknown>;
  }): Promise<GenerateProactiveMessageOutput> {
    this.calls.push(input);

    if (this.fail) {
      throw new Error("Proactive failed");
    }

    return makeProactiveResult(input.event_type, Boolean(input.dryRun));
  }
}

class FakeSchedulerCliService {
  public async runJob(input: { job: SchedulerJobType; dryRun?: boolean; debug?: boolean }): Promise<SchedulerJobResult> {
    return {
      job: input.job,
      status: "generated",
      dryRun: Boolean(input.dryRun),
      proactive_result: makeProactiveResult(input.job === "commitment_check" ? "missed_commitment" : input.job, Boolean(input.dryRun)),
      debug_info: input.debug ? { ok: true } : undefined
    };
  }

  public async runAllDue(input: { dryRun?: boolean; debug?: boolean } = {}): Promise<SchedulerAllDueResult> {
    return {
      checked_at: "2024-01-10T00:00:00.000Z",
      timezone: "UTC",
      due_jobs: ["morning_checkin"],
      results: [
        await this.runJob({ job: "morning_checkin", dryRun: input.dryRun, debug: input.debug })
      ]
    };
  }
}

function makeProactiveResult(eventType: ProactiveEventType, dryRun: boolean): GenerateProactiveMessageOutput {
  return {
    event_type: eventType,
    conversation_id: dryRun ? undefined : "conversation-1",
    assistant_message_id: dryRun ? undefined : "message-1",
    message: "Scheduled proactive message.",
    context_summary: {
      current_state_count: 0,
      active_commitment_count: 0,
      overdue_commitment_count: 0,
      due_soon_commitment_count: 0,
      missed_commitment_count: 0,
      cosmicq_memory_count: 0,
      recent_decision_count: 0,
      open_decision_count: 0,
      blindspot_count: 0,
      recent_message_count: 0,
      persona_file_slugs: []
    },
    dryRun
  };
}

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: overrides.id ?? "message-1",
    conversationId: overrides.conversationId ?? "conversation-1",
    role: overrides.role ?? "assistant",
    content: overrides.content ?? "Scheduled message",
    metadataJson: overrides.metadataJson ?? {
      proactive: true,
      event_type: "morning_checkin"
    },
    createdAt: overrides.createdAt ?? new Date("2024-01-10T09:00:00Z")
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "commitment-1",
    title: overrides.title ?? "Commitment",
    description: overrides.description ?? null,
    status: overrides.status ?? "open",
    dueAt: overrides.dueAt ?? null,
    createdFromMessageId: overrides.createdFromMessageId ?? null,
    completedAt: overrides.completedAt ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

async function listen(server: ReturnType<typeof createApp>): Promise<void> {
  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });
}

async function close(server: ReturnType<typeof createApp>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

void formatSchedulerJobCliOutput;
