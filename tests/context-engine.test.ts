import test from "node:test";
import assert from "node:assert/strict";

import type { Commitment } from "../src/db/repositories/commitments";
import type { Message } from "../src/db/repositories/conversations";
import type { Decision } from "../src/db/repositories/decisions";
import type { ContextSourceChunkRow } from "../src/db/repositories/contextSourceChunks";
import type { CreateMemoryInput, Memory, UpdateMemoryInput } from "../src/db/repositories/memory";
import type {
  CreateMemoryDocumentInput,
  CreateMemoryDocumentVersionInput,
  CreateMemoryUpdateLogInput,
  MemoryDocument,
  MemoryDocumentType,
  MemoryDocumentVersion,
  MemoryUpdateLog
} from "../src/db/repositories/memoryDocuments";
import type { PersonaFile } from "../src/db/repositories/personaFiles";
import type { Queryable } from "../src/db/repositories/types";
import {
  ContextBudgetManager,
  ContextEngine,
  ConversationContextSelector,
  formatContextBundleForCli,
  getMemoryDocumentTypesForIntent,
  getMemoryTypesForIntent,
  IntentClassifier,
  parseContextCliArgs,
  PersonaContextSelector,
  SourceContextSelector,
  validateContextCliOptions,
  type ContextBundle,
  type ContextMemory,
  type ContextPersonaFile,
  type ContextSourceChunk,
  type IntentClassification,
  type MemoryContextRepository,
  MemoryContextSelector
} from "../src/modules/context";
import type { MemoryRepository } from "../src/modules/memory";
import type { MemoryDocumentRepository } from "../src/modules/memoryDocuments";

const fakeDb = {} as Queryable;

test("intent classifier handles Step 7 examples", () => {
  const classifier = new IntentClassifier();

  assert.deepEqual(classifier.classify("I'm confused whether to raise now or wait").primary_intent, "fundraising");
  assert.ok(classifier.classify("I'm confused whether to raise now or wait").secondary_intents.includes("decision"));
  assert.equal(classifier.classify("I feel stuck and demotivated").primary_intent, "emotional_reset");

  const positioning = classifier.classify("Review Cosmic Q positioning");
  assert.equal(positioning.primary_intent, "strategy");
  assert.ok(positioning.secondary_intents.includes("product"));

  assert.equal(classifier.classify("What did I commit to yesterday?").primary_intent, "memory_review");

  const sourceGrounding = classifier.classify("According to Sam's talks, what would he say about ambition?");
  assert.equal(sourceGrounding.primary_intent, "source_grounding");
  assert.ok(sourceGrounding.secondary_intents.includes("ambition"));
  assert.equal(classifier.classify("Hello there").primary_intent, "generic");
});

test("persona selector always includes foundational files and selects fundraising persona", async () => {
  const selector = makePersonaSelector([
    makePersona({ slug: "sama_core_character", category: "foundational" }),
    makePersona({ slug: "sama_operating_principles", category: "foundational" }),
    makePersona({ slug: "sama_communication_style", category: "communication_style" }),
    makePersona({ slug: "sama_worldview", category: "worldview" }),
    makePersona({ slug: "sama_on_founders", category: "founder_advice" }),
    makePersona({ slug: "sama_on_fundraising_and_investors", category: "fundraising" }),
    makePersona({ slug: "sam_altman_persona_files_combined", category: "comprehensive_master", isFoundational: true })
  ]);

  const result = await selector.selectPersonaFiles(makeIntent("fundraising"));

  assert.deepEqual(result.foundational_persona_files.map((file) => file.slug), [
    "sama_core_character",
    "sama_operating_principles",
    "sama_communication_style",
    "sama_worldview",
    "sama_on_founders"
  ]);
  assert.deepEqual(result.relevant_persona_files.map((file) => file.slug), ["sama_on_fundraising_and_investors"]);
  assert.equal(result.combined_master_loaded, false);
});

test("persona selector reads persona main_text instead of legacy content_markdown", async () => {
  const selector = makePersonaSelector([
    makePersona({
      slug: "sama_core_character",
      category: "foundational",
      mainText: "Actual imported markdown body.",
      contentMarkdown: "Legacy content should not be used.",
      isFoundational: true
    })
  ]);

  const result = await selector.selectPersonaFiles(makeIntent("generic"));

  assert.equal(result.foundational_persona_files[0]?.main_text, "Actual imported markdown body.");
});

test("persona selector maps product intent and avoids duplicate foundational files", async () => {
  const selector = makePersonaSelector([
    makePersona({ slug: "sama_core_character", category: "foundational", isFoundational: true }),
    makePersona({ slug: "sama_on_founders", category: "founder_advice", isFoundational: true }),
    makePersona({ slug: "sama_product", category: "product", isFoundational: true }),
    makePersona({ slug: "sama_on_startups", category: "startup_judgment" })
  ]);

  const result = await selector.selectPersonaFiles(makeIntent("product"));

  assert.deepEqual(result.foundational_persona_files.map((file) => file.slug), [
    "sama_core_character",
    "sama_on_founders"
  ]);
  assert.deepEqual(result.relevant_persona_files.map((file) => file.slug), [
    "sama_product",
    "sama_on_startups"
  ]);
});

test("persona selector ignores DB is_foundational=true unless file is allowlisted", async () => {
  const selector = makePersonaSelector([
    makePersona({ slug: "sama_core_character", category: "foundational", isFoundational: false }),
    makePersona({ slug: "sama_on_fundraising_and_investors", category: "fundraising", isFoundational: true }),
    makePersona({ slug: "sama_on_product_and_users", category: "product", isFoundational: true })
  ]);

  const result = await selector.selectPersonaFiles(makeIntent("generic"));

  assert.deepEqual(result.foundational_persona_files.map((file) => file.slug), ["sama_core_character"]);
});

test("persona selector loads combined master only for broad full persona request", async () => {
  const personaFiles = [
    makePersona({ slug: "sama_core_character", category: "foundational" }),
    makePersona({ slug: "sam_altman_persona_files_combined", title: "Sam Altman Persona - Comprehensive Combined Master Persona File", category: "comprehensive_master", isFoundational: true })
  ];
  const selector = makePersonaSelector(personaFiles);

  const generic = await selector.selectPersonaFiles(makeIntent("generic"));
  assert.equal(generic.combined_master_loaded, false);
  assert.deepEqual(generic.relevant_persona_files.map((file) => file.slug), []);

  const broad = await selector.selectPersonaFiles({
    ...makeIntent("generic"),
    retrieval_hints: ["give", "full", "sam", "altman", "persona", "model"]
  });
  assert.equal(broad.combined_master_loaded, true);
  assert.equal(broad.combined_master_reason, "broad_full_persona_request");
  assert.deepEqual(broad.relevant_persona_files.map((file) => file.slug), ["sam_altman_persona_files_combined"]);
});

test("memory selector includes current state and separates Cosmic Q context", async () => {
  const memoryRepository = new InMemoryMemoryRepository([
    makeMemory({ id: "current", memoryType: "current_state", title: "Current bottleneck", importanceScore: 7 }),
    makeMemory({ id: "cosmicq", memoryType: "cosmicq_company", title: "Cosmic Q vision", importanceScore: 10 }),
    makeMemory({ id: "old", memoryType: "current_state", status: "outdated", title: "Old state", importanceScore: 10 })
  ]);
  const selector = new MemoryContextSelector({
    db: fakeDb,
    memoryRepository,
    repository: makeMemoryContextRepository()
  });

  const result = await selector.selectMemory({
    userMessage: "What should I focus on?",
    intent: makeIntent("generic")
  });

  assert.deepEqual(result.relevant_user_memories.map((memory) => memory.id), ["current"]);
  assert.deepEqual(result.cosmicq_context.map((memory) => memory.id), ["cosmicq"]);
});

test("memory selector uses emotional and execution intent memory types", async () => {
  assert.deepEqual(getMemoryTypesForIntent("emotional_reset"), [
    "personal_character",
    "founder_character",
    "blindspot",
    "current_state"
  ]);
  assert.deepEqual(getMemoryTypesForIntent("execution"), [
    "current_state",
    "commitment",
    "blindspot",
    "founder_character"
  ]);

  const memoryRepository = new InMemoryMemoryRepository([
    makeMemory({ id: "commitment-memory", memoryType: "commitment", title: "Ship demo", importanceScore: 8 }),
    makeMemory({ id: "blindspot", memoryType: "blindspot", title: "Avoids users", importanceScore: 9 }),
    makeMemory({ id: "preference", memoryType: "preference", title: "Likes terse answers", importanceScore: 10 })
  ]);
  const selector = new MemoryContextSelector({
    db: fakeDb,
    memoryRepository,
    repository: makeMemoryContextRepository({
      commitments: [makeCommitment({ id: "commitment-1", title: "Send demo to user" })]
    })
  });

  const result = await selector.selectMemory({
    userMessage: "I need to execute",
    intent: makeIntent("execution")
  });

  assert.deepEqual(result.relevant_user_memories.map((memory) => memory.memory_type), ["commitment", "blindspot"]);
  assert.equal(result.active_commitments[0]?.id, "commitment-1");
});

test("memory selector prefers living memory documents when available", async () => {
  assert.deepEqual(getMemoryDocumentTypesForIntent(makeIntent("fundraising")), [
    "current_working",
    "founder_persona",
    "cosmicq_progress"
  ]);
  assert.deepEqual(getMemoryDocumentTypesForIntent(makeIntent("emotional_reset")), [
    "current_working",
    "personal_persona",
    "founder_persona"
  ]);
  assert.deepEqual(getMemoryDocumentTypesForIntent(makeIntent("generic")), [
    "current_working",
    "founder_persona",
    "cosmicq_progress"
  ]);
  assert.deepEqual(getMemoryDocumentTypesForIntent(makeIntent("strategy")), [
    "current_working",
    "cosmicq_progress",
    "founder_persona"
  ]);

  const selector = new MemoryContextSelector({
    db: fakeDb,
    memoryRepository: new InMemoryMemoryRepository([
      makeMemory({ id: "legacy", memoryType: "current_state", title: "Legacy row" })
    ]),
    memoryDocumentRepository: makeMemoryDocumentRepository([
      makeMemoryDocument({ memoryType: "current_working", slug: "current_working_memory" }),
      makeMemoryDocument({ memoryType: "founder_persona", slug: "founder_persona_memory" }),
      makeMemoryDocument({ memoryType: "cosmicq_progress", slug: "cosmicq_progress_memory" }),
      makeMemoryDocument({ memoryType: "personal_persona", slug: "personal_persona_memory" })
    ]),
    includeMemoryDocuments: true,
    repository: makeMemoryContextRepository()
  });

  const result = await selector.selectMemory({
    userMessage: "Should I raise now?",
    intent: makeIntent("fundraising")
  });

  assert.deepEqual(result.memory_documents?.map((doc) => doc.memory_type), [
    "current_working",
    "founder_persona",
    "cosmicq_progress"
  ]);
  assert.deepEqual(result.relevant_user_memories, []);
});

test("conversation selector includes recent messages and respects cap", async () => {
  const messages = Array.from({ length: 15 }, (_, index) =>
    makeMessage({ id: `message-${index + 1}`, content: `Message ${index + 1}` })
  );
  const selector = new ConversationContextSelector(fakeDb, {
    listMessagesForConversation: async () => messages
  });

  const selected = await selector.selectRecentMessages("conversation-1", 3);

  assert.deepEqual(selected.map((message) => message.id), ["message-13", "message-14", "message-15"]);
});

test("source selector only includes chunks for source-grounding or explicit requests", async () => {
  let calls = 0;
  const selector = new SourceContextSelector(fakeDb, {
    searchSourceChunksForContext: async (_db, input) => {
      calls += 1;
      return [makeSourceChunk({ chunkId: "chunk-1" }), makeSourceChunk({ chunkId: "chunk-2" })].slice(0, input.limit);
    }
  });

  assert.deepEqual(await selector.selectSourceChunks({
    userMessage: "Help me focus",
    intent: makeIntent("generic")
  }), []);
  assert.equal(calls, 0);

  const grounding = await selector.selectSourceChunks({
    userMessage: "According to Sam, how should I think about ambition?",
    intent: makeIntent("source_grounding", ["ambition"]),
    limit: 1
  });
  assert.deepEqual(grounding.map((chunk) => chunk.chunk_id), ["chunk-1"]);

  const explicit = await selector.selectSourceChunks({
    userMessage: "What did Sam say about users?",
    intent: makeIntent("generic")
  });
  assert.equal(explicit.length, 2);

  const explicitDebug = await selector.selectSourceChunks({
    userMessage: "Help me focus",
    intent: makeIntent("generic"),
    includeSources: true,
    limit: 1
  });
  assert.equal(explicitDebug.length, 1);
});

test("budget manager respects total budget and truncates lower priority sections first", () => {
  const bundle = makeBundle({
    relevant_user_memories: [makeContextMemory({ id: "memory-1", content: "Current state is user discovery." })],
    recent_decisions: [
      { id: "decision-1", title: "Decision", decision: repeatWords("decision", 20), status: "open", created_at: new Date().toISOString() }
    ],
    relevant_source_chunks: Array.from({ length: 4 }, (_, index) =>
      makeContextSourceChunk({ chunk_id: `chunk-${index}`, text: repeatWords("source", 40) })
    )
  });
  const budgeted = new ContextBudgetManager().applyBudget(bundle, 140);
  const sourceReport = budgeted.budget_report.sections.find((section) => section.section === "relevant_source_chunks");

  assert.ok(budgeted.budget_report.total_words <= 140);
  assert.ok(sourceReport?.truncated);
  assert.ok((sourceReport?.dropped_item_count ?? 0) > 0);
  assert.equal(budgeted.relevant_user_memories.length, 1);
});

test("context engine builds a full bundle with injected selectors", async () => {
  const engine = new ContextEngine({
    intentClassifier: new IntentClassifier(),
    personaSelector: {
      selectPersonaFiles: async () => ({
        foundational_persona_files: [makeContextPersona({ slug: "sama_foundational", is_foundational: true })],
        relevant_persona_files: [makeContextPersona({ slug: "sama_fundraising", category: "sama_fundraising" })]
      })
    },
    memorySelector: {
      selectMemory: async () => ({
        relevant_user_memories: [makeContextMemory({ id: "memory-1", memory_type: "current_state" })],
        memory_documents: [{
          id: "memory-doc-1",
          memory_type: "current_working",
          title: "Current Working Memory",
          slug: "current_working_memory",
          main_text: "# Current Working Memory\n\n## Current Priority\n- Ship.",
          status: "active",
          updated_at: new Date("2024-01-01T00:00:00Z").toISOString()
        }],
        cosmicq_context: [makeContextMemory({ id: "cosmicq-1", memory_type: "cosmicq_company" })],
        active_commitments: [
          { id: "commitment-1", title: "Ship demo", description: "Send demo.", status: "open", due_at: null }
        ],
        recent_decisions: [
          {
            id: "decision-1",
            title: "Decision",
            decision: "Keep the scope narrow.",
            status: "open",
            created_at: new Date("2024-01-01T00:00:00Z").toISOString()
          }
        ]
      })
    },
    conversationSelector: {
      selectRecentMessages: async () => [makeMessage({ id: "message-1", content: "Recent message" })].map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        created_at: message.createdAt.toISOString()
      }))
    },
    sourceSelector: {
      selectSourceChunks: async () => [makeContextSourceChunk({ chunk_id: "source-chunk-1" })]
    }
  });

  const bundle = await engine.buildContext({
    user_message: "Should I raise now?",
    conversation_id: "conversation-1",
    debug: true,
    include_sources: true
  });

  assert.equal(bundle.intent.primary_intent, "fundraising");
  assert.equal(bundle.foundational_persona_files[0]?.slug, "sama_foundational");
  assert.equal(bundle.relevant_persona_files[0]?.slug, "sama_fundraising");
  assert.equal(bundle.memory_documents?.[0]?.slug, "current_working_memory");
  assert.equal(bundle.relevant_user_memories.length, 1);
  assert.equal(bundle.cosmicq_context.length, 1);
  assert.equal(bundle.active_commitments.length, 1);
  assert.equal(bundle.recent_decisions.length, 1);
  assert.equal(bundle.recent_conversation_messages.length, 1);
  assert.equal(bundle.relevant_source_chunks.length, 1);
  assert.equal(bundle.combined_master_loaded, false);
  assert.ok(bundle.debug_info);
});

test("context engine works without conversation_id and with empty backing services", async () => {
  const bundle = await new ContextEngine().buildContext({
    user_message: "Help me think clearly."
  });

  assert.equal(bundle.intent.primary_intent, "generic");
  assert.equal(bundle.foundational_persona_files[0]?.fallback, true);
  assert.deepEqual(bundle.recent_conversation_messages, []);
  assert.deepEqual(bundle.relevant_user_memories, []);
});

test("context CLI parses arguments and formats debug output", () => {
  const options = parseContextCliArgs([
    "--message=Should I raise now?",
    "--conversation-id=conversation-1",
    "--debug",
    "--include-sources"
  ]);

  assert.deepEqual(validateContextCliOptions(options), []);
  assert.equal(options.message, "Should I raise now?");
  assert.equal(options.conversationId, "conversation-1");
  assert.equal(options.debug, true);
  assert.equal(options.includeSources, true);
  assert.match(validateContextCliOptions(parseContextCliArgs([])).join(" "), /--message is required/);

  const output = formatContextBundleForCli(makeBundle(), true);
  assert.match(output, /Context bundle report/);
  assert.match(output, /Full ContextBundle/);
});

function makePersonaSelector(personaFiles: PersonaFile[]): PersonaContextSelector {
  return new PersonaContextSelector(fakeDb, {
    listFoundationalPersonaFiles: async () => personaFiles.filter((file) => file.isFoundational),
    listPersonaFiles: async () => personaFiles,
    getPersonaFileBySlug: async (_db, slug) => personaFiles.find((file) => file.slug === slug) ?? null,
    listPersonaFilesByCategory: async (_db, category) => personaFiles.filter((file) => file.category === category)
  });
}

class InMemoryMemoryRepository implements MemoryRepository {
  public constructor(private readonly memories: Memory[]) {}

  public async createMemory(_db: Queryable, input: CreateMemoryInput): Promise<Memory> {
    const memory = makeMemory({
      id: `memory-${this.memories.length + 1}`,
      memoryType: input.memoryType,
      title: input.title,
      content: input.content,
      importanceScore: input.importanceScore ?? 5,
      confidenceScore: input.confidenceScore ?? null,
      status: input.status ?? "active",
      sourceConversationId: input.sourceConversationId ?? null,
      metadataJson: input.metadataJson ?? {}
    });
    this.memories.push(memory);
    return memory;
  }

  public async updateMemory(_db: Queryable, id: string, input: UpdateMemoryInput): Promise<Memory | null> {
    const memory = this.memories.find((candidate) => candidate.id === id);

    if (!memory) {
      return null;
    }

    Object.assign(memory, input);
    return memory;
  }

  public async getMemoryById(_db: Queryable, id: string): Promise<Memory | null> {
    return this.memories.find((memory) => memory.id === id) ?? null;
  }

  public async listMemoryByType(_db: Queryable, memoryType: string): Promise<Memory[]> {
    return this.memories.filter((memory) => memory.memoryType === memoryType);
  }

  public async listActiveMemory(): Promise<Memory[]> {
    return this.memories.filter((memory) => memory.status === "active");
  }

  public async markMemoryOutdated(db: Queryable, id: string): Promise<Memory | null> {
    return this.updateMemory(db, id, { status: "outdated" });
  }
}

function makeMemoryContextRepository(overrides: {
  commitments?: Commitment[];
  decisions?: Decision[];
} = {}): MemoryContextRepository {
  return {
    listOpenCommitments: async () => overrides.commitments ?? [],
    listDecisions: async () => overrides.decisions ?? []
  };
}

function makeMemoryDocumentRepository(documents: MemoryDocument[]): MemoryDocumentRepository {
  return {
    createMemoryDocument: async (_db: Queryable, input: CreateMemoryDocumentInput) => makeMemoryDocument({
      ownerId: input.ownerId,
      memoryType: input.memoryType,
      title: input.title,
      slug: input.slug,
      mainText: input.mainText,
      status: input.status
    }),
    getMemoryDocumentBySlug: async (_db, slug) => documents.find((document) => document.slug === slug) ?? null,
    getMemoryDocumentsByOwner: async (_db, ownerId = "cosmicq_founder") => documents.filter((document) => document.ownerId === ownerId),
    getActiveMemoryDocuments: async (_db, ownerId = "cosmicq_founder") => documents.filter((document) => document.ownerId === ownerId && document.status === "active"),
    getMemoryDocumentByType: async (_db, memoryType, ownerId = "cosmicq_founder") => documents.find((document) => document.ownerId === ownerId && document.memoryType === memoryType) ?? null,
    updateMemoryDocumentText: async (_db, id, input) => {
      const document = documents.find((candidate) => candidate.id === id);
      if (document) {
        document.mainText = input.mainText;
      }
      return document ?? null;
    },
    createMemoryDocumentVersion: async (_db, input: CreateMemoryDocumentVersionInput): Promise<MemoryDocumentVersion> => ({
      id: "version-1",
      memoryDocumentId: input.memoryDocumentId,
      versionNumber: input.versionNumber,
      mainText: input.mainText,
      changeSummary: input.changeSummary ?? null,
      sourceConversationId: input.sourceConversationId ?? null,
      sourceMessageIds: input.sourceMessageIds ?? [],
      createdAt: new Date("2024-01-01T00:00:00Z")
    }),
    getLatestVersionNumber: async () => 0,
    listMemoryDocumentVersions: async () => [],
    createMemoryUpdateLog: async (_db, input: CreateMemoryUpdateLogInput): Promise<MemoryUpdateLog> => ({
      id: "log-1",
      conversationId: input.conversationId ?? null,
      status: input.status,
      memoryTypesConsidered: input.memoryTypesConsidered ?? [],
      memoryTypesUpdated: input.memoryTypesUpdated ?? [],
      updateSummary: input.updateSummary ?? null,
      errorMessage: input.errorMessage ?? null,
      rawModelOutput: input.rawModelOutput ?? null,
      metadataJson: input.metadataJson ?? {},
      createdAt: new Date("2024-01-01T00:00:00Z")
    }),
    listMemoryUpdateLogsForConversation: async () => []
  };
}

function makeIntent(primaryIntent: IntentClassification["primary_intent"], secondaryIntents: IntentClassification["secondary_intents"] = []): IntentClassification {
  return {
    primary_intent: primaryIntent,
    secondary_intents: secondaryIntents,
    confidence_score: 0.9,
    reason: "Test intent.",
    retrieval_hints: [primaryIntent, ...secondaryIntents]
  };
}

function makePersona(overrides: Partial<PersonaFile> = {}): PersonaFile {
  const now = new Date("2024-01-01T00:00:00Z");
  const slug = overrides.slug ?? "sama_foundational";

  return {
    id: overrides.id ?? slug,
    personaId: overrides.personaId ?? "sama",
    slug,
    title: overrides.title ?? slug,
    category: overrides.category ?? slug,
    mainText: overrides.mainText ?? overrides.contentMarkdown ?? `# ${slug}\n\nPersona content.`,
    contentMarkdown: overrides.contentMarkdown ?? overrides.mainText ?? `# ${slug}\n\nPersona content.`,
    isFoundational: overrides.isFoundational ?? false,
    sourceType: overrides.sourceType ?? "generated_persona_md",
    confidenceScore: overrides.confidenceScore ?? 0.8,
    sourceIds: overrides.sourceIds ?? [],
    rawMetadataJson: overrides.rawMetadataJson ?? {},
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeMemory(overrides: Partial<Memory> = {}): Memory {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "memory-1",
    memoryType: overrides.memoryType ?? "current_state",
    title: overrides.title ?? "Memory",
    content: overrides.content ?? "Useful durable memory.",
    importanceScore: overrides.importanceScore ?? 5,
    confidenceScore: overrides.confidenceScore ?? 0.8,
    status: overrides.status ?? "active",
    sourceConversationId: overrides.sourceConversationId ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeMemoryDocument(overrides: Partial<MemoryDocument> = {}): MemoryDocument {
  const now = new Date("2024-01-01T00:00:00Z");
  const memoryType = overrides.memoryType ?? "current_working";

  return {
    id: overrides.id ?? `${memoryType}-doc`,
    ownerId: overrides.ownerId ?? "cosmicq_founder",
    memoryType,
    title: overrides.title ?? `${memoryType} memory`,
    slug: overrides.slug ?? `${memoryType}_memory`,
    mainText: overrides.mainText ?? `# ${memoryType}\n\nUseful markdown memory.`,
    status: overrides.status ?? "active",
    rawMetadataJson: overrides.rawMetadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "commitment-1",
    title: overrides.title ?? "Ship demo",
    description: overrides.description ?? "Send the demo to a user.",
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
    decision: overrides.decision ?? "Keep the scope narrow.",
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

function makeMessage(overrides: Partial<Message> = {}): Message {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "message-1",
    conversationId: overrides.conversationId ?? "conversation-1",
    role: overrides.role ?? "user",
    content: overrides.content ?? "Message content.",
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now
  };
}

function makeSourceChunk(overrides: Partial<ContextSourceChunkRow> = {}): ContextSourceChunkRow {
  return {
    chunkId: overrides.chunkId ?? "chunk-1",
    sourceId: overrides.sourceId ?? "source-1",
    sourceTitle: overrides.sourceTitle ?? "Sam Source",
    sourceUrl: overrides.sourceUrl ?? "https://example.com/source",
    chunkIndex: overrides.chunkIndex ?? 0,
    text: overrides.text ?? "Source chunk text."
  };
}

function makeContextPersona(overrides: Partial<ContextPersonaFile> = {}): ContextPersonaFile {
  const slug = overrides.slug ?? "sama_foundational";

  return {
    id: overrides.id ?? slug,
    slug,
    title: overrides.title ?? slug,
    category: overrides.category ?? slug,
    main_text: overrides.main_text ?? overrides.content_markdown ?? `# ${slug}\n\nPersona content.`,
    content_markdown: overrides.content_markdown ?? overrides.main_text ?? `# ${slug}\n\nPersona content.`,
    is_foundational: overrides.is_foundational ?? false,
    source_ids: overrides.source_ids ?? [],
    text_length: overrides.text_length,
    fallback: overrides.fallback
  };
}

function makeContextMemory(overrides: Partial<ContextMemory> = {}): ContextMemory {
  return {
    id: overrides.id ?? "memory-1",
    memory_type: overrides.memory_type ?? "current_state",
    title: overrides.title ?? "Memory",
    content: overrides.content ?? "Useful durable memory.",
    importance_score: overrides.importance_score ?? 5,
    confidence_score: overrides.confidence_score ?? 0.8,
    status: overrides.status ?? "active",
    updated_at: overrides.updated_at ?? new Date("2024-01-01T00:00:00Z").toISOString()
  };
}

function makeContextSourceChunk(overrides: Partial<ContextSourceChunk> = {}): ContextSourceChunk {
  return {
    chunk_id: overrides.chunk_id ?? "chunk-1",
    source_id: overrides.source_id ?? "source-1",
    source_title: overrides.source_title ?? "Sam Source",
    source_url: overrides.source_url ?? "https://example.com/source",
    chunk_index: overrides.chunk_index ?? 0,
    text: overrides.text ?? "Source chunk text.",
    relevance_reason: overrides.relevance_reason ?? "Test match."
  };
}

function makeBundle(overrides: Partial<ContextBundle> = {}): ContextBundle {
  return {
    intent: overrides.intent ?? makeIntent("generic"),
    core_system_identity: overrides.core_system_identity ?? "You are Sama Mentor.",
    foundational_persona_files: overrides.foundational_persona_files ?? [
      makeContextPersona({ slug: "sama_foundational", is_foundational: true })
    ],
    relevant_persona_files: overrides.relevant_persona_files ?? [],
    relevant_user_memories: overrides.relevant_user_memories ?? [],
    cosmicq_context: overrides.cosmicq_context ?? [],
    active_commitments: overrides.active_commitments ?? [],
    recent_decisions: overrides.recent_decisions ?? [],
    recent_conversation_messages: overrides.recent_conversation_messages ?? [],
    relevant_source_chunks: overrides.relevant_source_chunks ?? [],
    response_rules: overrides.response_rules ?? ["Be direct."],
    combined_master_loaded: overrides.combined_master_loaded ?? false,
    combined_master_reason: overrides.combined_master_reason,
    budget_report: overrides.budget_report ?? { max_words: 6000, total_words: 0, sections: [] },
    debug_info: overrides.debug_info
  };
}

function repeatWords(word: string, count: number): string {
  return Array.from({ length: count }, () => word).join(" ");
}
