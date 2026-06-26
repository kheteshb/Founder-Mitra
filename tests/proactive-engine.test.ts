import test from "node:test";
import assert from "node:assert/strict";

import type { Commitment } from "../src/db/repositories/commitments";
import type { Conversation, CreateConversationInput, Message } from "../src/db/repositories/conversations";
import type { Decision } from "../src/db/repositories/decisions";
import type { Memory } from "../src/db/repositories/memory";
import type { Queryable } from "../src/db/repositories/types";
import type { ContextPersonaFile } from "../src/modules/context";
import { EmptyModelResponseError, type GenerateTextInput, type ModelProvider } from "../src/modules/models";
import {
  PROACTIVE_EVENT_CONFIGS,
  PROACTIVE_EVENT_TYPES,
  ProactiveContextBuilder,
  ProactiveEngineService,
  ProactivePromptBuilder,
  ProactiveValidationError,
  formatProactiveCliOutput,
  parseProactiveCliArgs,
  runProactiveCli,
  validateProactiveCliOptions,
  type GenerateProactiveMessageOutput,
  type ProactiveContext,
  type ProactiveContextRepository,
  type ProactiveConversationRepository,
  type ProactiveEventType
} from "../src/modules/proactive";

const fakeDb = {} as Queryable;

test("all proactive event types have usable config", () => {
  assert.deepEqual(PROACTIVE_EVENT_TYPES, [
    "morning_checkin",
    "evening_review",
    "weekly_review",
    "missed_commitment",
    "strategic_drift_warning",
    "fundraising_followup",
    "product_focus_push"
  ]);

  for (const eventType of PROACTIVE_EVENT_TYPES) {
    const config = PROACTIVE_EVENT_CONFIGS[eventType];
    assert.equal(config.eventType, eventType);
    assert.ok(config.purpose.length > 0);
    assert.ok(config.defaultTitle.length > 0);
    assert.ok(config.requiredContext.length > 0);
    assert.ok(config.responseBehavior.length > 0);
    assert.ok(config.maxResponseWords > 0);
  }
});

test("proactive context builder gathers founder state, commitments, decisions, blindspots, conversation, and persona", async () => {
  const repository = makeContextRepository({
    memories: [
      makeMemory({ id: "state-1", memoryType: "current_state", title: "Current bottleneck" }),
      makeMemory({ id: "cosmicq-1", memoryType: "cosmicq_company", title: "Cosmic Q positioning" }),
      makeMemory({ id: "blindspot-1", memoryType: "blindspot", title: "Avoids users" }),
      makeMemory({ id: "founder-1", memoryType: "founder_character", title: "High agency" })
    ],
    commitments: [
      makeCommitment({ id: "overdue", title: "Call users", dueAt: new Date("2024-01-08T00:00:00Z") }),
      makeCommitment({ id: "soon", title: "Send memo", dueAt: new Date("2024-01-11T00:00:00Z") }),
      makeCommitment({ id: "missed", title: "Missed deck", status: "missed", dueAt: new Date("2024-01-01T00:00:00Z") })
    ],
    decisions: [
      makeDecision({ id: "decision-1", title: "Wedge", status: "open" })
    ],
    messages: [
      makeMessage({ id: "message-1", role: "user", content: "Review my positioning." })
    ]
  });
  const builder = new ProactiveContextBuilder({
    db: fakeDb,
    repository,
    personaSelector: makePersonaSelector(["sama_foundational"]),
    now: new Date("2024-01-10T00:00:00Z")
  });

  const context = await builder.buildContext({
    event_type: "morning_checkin",
    conversation_id: "conversation-1"
  });

  assert.equal(context.current_founder_state.length, 1);
  assert.equal(context.active_commitments.length, 2);
  assert.equal(context.overdue_commitments[0]?.id, "overdue");
  assert.equal(context.due_soon_commitments[0]?.id, "soon");
  assert.equal(context.missed_commitments[0]?.id, "missed");
  assert.equal(context.cosmicq_context.length, 1);
  assert.equal(context.recent_decisions.length, 1);
  assert.equal(context.open_decisions.length, 1);
  assert.equal(context.founder_patterns.length, 2);
  assert.equal(context.recent_conversation_messages.length, 1);
  assert.deepEqual(context.summary.persona_file_slugs, ["sama_foundational"]);
});

test("proactive prompt builder includes event purpose, context, style rules, and event-specific differences", () => {
  const promptBuilder = new ProactivePromptBuilder();
  const morning = promptBuilder.buildPrompt(makeProactiveContext("morning_checkin"));
  const evening = promptBuilder.buildPrompt(makeProactiveContext("evening_review"));
  const weekly = promptBuilder.buildPrompt(makeProactiveContext("weekly_review"));
  const missed = promptBuilder.buildPrompt(makeProactiveContext("missed_commitment"));

  assert.match(morning.systemInstruction, /direct, concise, specific/);
  assert.match(morning.messages[0]?.content ?? "", /Start the founder's day/);
  assert.match(morning.messages[0]?.content ?? "", /Current founder state/);
  assert.match(morning.messages[0]?.content ?? "", /Cosmic Q positioning/);
  assert.match(morning.messages[0]?.content ?? "", /Sama Foundational/);
  assert.match(evening.messages[0]?.content ?? "", /Ask what shipped/);
  assert.match(weekly.messages[0]?.content ?? "", /Force one focus for next week/);
  assert.match(missed.messages[0]?.content ?? "", /Call out the missed commitment directly/);
});

test("proactive engine validates event type", async () => {
  const service = makeEngineService();

  await assert.rejects(
    () => service.generateProactiveMessage({ event_type: "not_real" as ProactiveEventType }),
    ProactiveValidationError
  );
});

test("proactive engine returns dry-run without saving", async () => {
  const repository = new InMemoryProactiveRepository();
  const modelProvider = new FakeModelProvider("Your wedge is too abstract. Talk to five users today.");
  const service = makeEngineService({ repository, modelProvider });

  const result = await service.generateProactiveMessage({
    event_type: "product_focus_push",
    dryRun: true,
    debug: true
  });

  assert.equal(result.dryRun, true);
  assert.equal(result.conversation_id, undefined);
  assert.equal(result.assistant_message_id, undefined);
  assert.equal(repository.conversations.length, 0);
  assert.equal(repository.messages.length, 0);
  assert.ok(result.debug_info);
});

test("proactive engine creates conversation and saves assistant message when not dry-run", async () => {
  const repository = new InMemoryProactiveRepository();
  const service = makeEngineService({
    repository,
    modelProvider: new FakeModelProvider("What matters today is user proof. Call five founders.")
  });

  const result = await service.generateProactiveMessage({
    event_type: "morning_checkin"
  });

  assert.equal(result.dryRun, false);
  assert.equal(result.conversation_id, "conversation-1");
  assert.equal(result.assistant_message_id, "message-1");
  assert.equal(repository.conversations[0]?.title, "Morning Check-in");
  assert.equal(repository.messages[0]?.role, "assistant");
  assert.equal(repository.messages[0]?.metadataJson.proactive, true);
  assert.equal(repository.messages[0]?.metadataJson.event_type, "morning_checkin");
  assert.ok(repository.messages[0]?.metadataJson.generated_at);
  assert.ok(repository.messages[0]?.metadataJson.context_summary);
});

test("proactive engine saves into provided conversation", async () => {
  const repository = new InMemoryProactiveRepository();
  const service = makeEngineService({
    repository,
    modelProvider: new FakeModelProvider("Do it, kill it, or change the plan.")
  });

  const result = await service.generateProactiveMessage({
    event_type: "missed_commitment",
    conversation_id: "existing-conversation"
  });

  assert.equal(result.conversation_id, "existing-conversation");
  assert.equal(repository.conversations.length, 0);
  assert.equal(repository.messages[0]?.conversationId, "existing-conversation");
});

test("proactive engine handles empty model response", async () => {
  const service = makeEngineService({
    modelProvider: new FakeModelProvider("   ")
  });

  await assert.rejects(
    () => service.generateProactiveMessage({ event_type: "weekly_review" }),
    EmptyModelResponseError
  );
});

test("proactive CLI rejects missing type and accepts dry-run/conversation/debug", async () => {
  assert.match(validateProactiveCliOptions(parseProactiveCliArgs([])).join(" "), /--type is required/);

  const options = parseProactiveCliArgs([
    "--type=weekly_review",
    "--conversation-id=conversation-1",
    "--dry-run",
    "--debug"
  ]);
  assert.deepEqual(validateProactiveCliOptions(options), []);
  assert.equal(options.eventType, "weekly_review");
  assert.equal(options.conversationId, "conversation-1");
  assert.equal(options.dryRun, true);
  assert.equal(options.debug, true);

  const output = await runProactiveCli(["--type=weekly_review", "--dry-run", "--debug"], {
    service: {
      generateProactiveMessage: async (input) => makeProactiveOutput({
        event_type: input.event_type,
        dryRun: Boolean(input.dryRun),
        debug_info: input.debug ? { ok: true } : undefined
      })
    }
  });

  assert.match(output, /Event type: weekly_review/);
  assert.match(output, /Dry run: true/);
  assert.match(output, /Context summary/);
  assert.match(output, /Debug info/);
});

test("proactive CLI formatter omits debug when not requested", () => {
  const output = formatProactiveCliOutput(makeProactiveOutput(), false);

  assert.match(output, /Generated proactive message/);
  assert.doesNotMatch(output, /Debug info/);
});

function makeEngineService(options: {
  repository?: ProactiveConversationRepository;
  modelProvider?: ModelProvider;
  context?: ProactiveContext;
} = {}): ProactiveEngineService {
  return new ProactiveEngineService({
    db: fakeDb,
    modelProvider: options.modelProvider ?? new FakeModelProvider("Generated proactive message."),
    contextBuilder: {
      buildContext: async (input) => options.context ?? makeProactiveContext(input.event_type)
    },
    repository: options.repository ?? new InMemoryProactiveRepository(),
    now: () => new Date("2024-01-10T00:00:00Z")
  });
}

class FakeModelProvider implements ModelProvider {
  public readonly name = "fake";

  public lastInput?: GenerateTextInput;

  public constructor(private readonly text: string) {}

  public async generateText(input: GenerateTextInput): Promise<{ text: string }> {
    this.lastInput = input;
    return { text: this.text };
  }

  public async generateStructured<T>(): Promise<{ data: T; rawText: string }> {
    throw new Error("Not used in proactive tests.");
  }

  public async embedText(): Promise<{ embedding: number[]; model: string }> {
    throw new Error("Not used in proactive tests.");
  }
}

class InMemoryProactiveRepository implements ProactiveConversationRepository {
  public conversations: Conversation[] = [];

  public messages: Message[] = [];

  public async createConversation(_db: Queryable, input: CreateConversationInput = {}): Promise<Conversation> {
    const conversation = makeConversation({
      id: `conversation-${this.conversations.length + 1}`,
      title: input.title ?? null,
      metadataJson: input.metadataJson ?? {}
    });
    this.conversations.push(conversation);
    return conversation;
  }

  public async addMessage(_db: Queryable, input: {
    conversationId: string;
    role: string;
    content: string;
    metadataJson?: Record<string, unknown>;
  }): Promise<Message> {
    const message = makeMessage({
      id: `message-${this.messages.length + 1}`,
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      metadataJson: input.metadataJson ?? {}
    });
    this.messages.push(message);
    return message;
  }
}

function makeContextRepository(overrides: {
  memories?: Memory[];
  commitments?: Commitment[];
  decisions?: Decision[];
  messages?: Message[];
}): ProactiveContextRepository {
  return {
    listActiveMemory: async () => overrides.memories ?? [],
    listCommitments: async () => overrides.commitments ?? [],
    listDecisions: async () => overrides.decisions ?? [],
    listMessagesForConversation: async () => overrides.messages ?? []
  };
}

function makePersonaSelector(slugs: string[]): {
  selectPersonaFiles: () => Promise<{
    foundational_persona_files: ContextPersonaFile[];
    relevant_persona_files: ContextPersonaFile[];
  }>;
} {
  return {
    selectPersonaFiles: async () => ({
      foundational_persona_files: slugs.slice(0, 1).map((slug) => makePersonaFile(slug, true)),
      relevant_persona_files: slugs.slice(1).map((slug) => makePersonaFile(slug, false))
    })
  };
}

function makeProactiveContext(eventType: ProactiveEventType = "morning_checkin"): ProactiveContext {
  const persona = [makePersonaFile("sama_foundational", true), makePersonaFile("sama_founder_advice", false)];
  const context = {
    event_type: eventType,
    current_founder_state: [makeMemory({ id: "state-1", memoryType: "current_state", title: "Current bottleneck" })],
    active_commitments: [makeCommitment({ id: "commitment-1", title: "Call five users" })],
    overdue_commitments: [makeCommitment({ id: "overdue", title: "Overdue user calls", dueAt: new Date("2024-01-08T00:00:00Z") })],
    due_soon_commitments: [makeCommitment({ id: "soon", title: "Send memo", dueAt: new Date("2024-01-11T00:00:00Z") })],
    missed_commitments: [makeCommitment({ id: "missed", title: "Missed deck", status: "missed" })],
    cosmicq_context: [makeMemory({ id: "cosmicq-1", memoryType: "cosmicq_company", title: "Cosmic Q positioning" })],
    recent_decisions: [makeDecision({ id: "decision-1", title: "Founder wedge" })],
    open_decisions: [makeDecision({ id: "decision-open", title: "Fundraising timing", status: "open" })],
    founder_patterns: [makeMemory({ id: "blindspot-1", memoryType: "blindspot", title: "Over-abstracts positioning" })],
    recent_conversation_messages: [makeMessage({ id: "message-1", role: "user", content: "I keep overbuilding." })],
    persona_files: persona
  };

  return {
    ...context,
    summary: {
      current_state_count: context.current_founder_state.length,
      active_commitment_count: context.active_commitments.length,
      overdue_commitment_count: context.overdue_commitments.length,
      due_soon_commitment_count: context.due_soon_commitments.length,
      missed_commitment_count: context.missed_commitments.length,
      cosmicq_memory_count: context.cosmicq_context.length,
      recent_decision_count: context.recent_decisions.length,
      open_decision_count: context.open_decisions.length,
      blindspot_count: context.founder_patterns.length,
      recent_message_count: context.recent_conversation_messages.length,
      persona_file_slugs: persona.map((file) => file.slug)
    }
  };
}

function makeProactiveOutput(overrides: Partial<GenerateProactiveMessageOutput> = {}): GenerateProactiveMessageOutput {
  return {
    event_type: overrides.event_type ?? "morning_checkin",
    conversation_id: overrides.conversation_id ?? "conversation-1",
    assistant_message_id: overrides.assistant_message_id ?? "message-1",
    message: overrides.message ?? "Generated proactive message.",
    context_summary: overrides.context_summary ?? makeProactiveContext().summary,
    debug_info: overrides.debug_info,
    dryRun: overrides.dryRun ?? false
  };
}

function makePersonaFile(slug: string, foundational: boolean): ContextPersonaFile {
  return {
    slug,
    title: slug === "sama_foundational" ? "Sama Foundational" : "Sama Founder Advice",
    category: slug,
    main_text: `# ${slug}\n\nBe direct and useful.`,
    content_markdown: `# ${slug}\n\nBe direct and useful.`,
    is_foundational: foundational,
    source_ids: []
  };
}

function makeMemory(overrides: Partial<Memory> = {}): Memory {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "memory-1",
    memoryType: overrides.memoryType ?? "current_state",
    title: overrides.title ?? "Memory",
    content: overrides.content ?? "Founder needs more user proof.",
    importanceScore: overrides.importanceScore ?? 8,
    confidenceScore: overrides.confidenceScore ?? 0.9,
    status: overrides.status ?? "active",
    sourceConversationId: overrides.sourceConversationId ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "commitment-1",
    title: overrides.title ?? "Call five users",
    description: overrides.description ?? "Talk to five founders about the wedge.",
    status: overrides.status ?? "open",
    dueAt: overrides.dueAt ?? null,
    createdFromMessageId: overrides.createdFromMessageId ?? null,
    completedAt: overrides.completedAt ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeDecision(overrides: Partial<Decision> = {}): Decision {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "decision-1",
    title: overrides.title ?? "Decision",
    context: overrides.context ?? "Context",
    decision: overrides.decision ?? "Focus Cosmic Q on founders first.",
    reasoning: overrides.reasoning ?? null,
    samaAdvice: overrides.samaAdvice ?? null,
    outcome: overrides.outcome ?? null,
    status: overrides.status ?? "open",
    createdFromMessageId: overrides.createdFromMessageId ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "conversation-1",
    title: overrides.title ?? "Conversation",
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: overrides.id ?? "message-1",
    conversationId: overrides.conversationId ?? "conversation-1",
    role: overrides.role ?? "user",
    content: overrides.content ?? "Message",
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? new Date("2024-01-01T00:00:00Z")
  };
}
