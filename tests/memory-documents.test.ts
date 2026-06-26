import test from "node:test";
import assert from "node:assert/strict";

import type {
  CreateMemoryDocumentInput,
  CreateMemoryDocumentVersionInput,
  CreateMemoryUpdateLogInput,
  MemoryDocument,
  MemoryDocumentType,
  MemoryDocumentVersion,
  MemoryUpdateLog
} from "../src/db/repositories/memoryDocuments";
import type { Queryable } from "../src/db/repositories/types";
import {
  DEFAULT_MEMORY_DOCUMENTS,
  MemoryDocumentService,
  MemoryDocumentUpdateService,
  buildMemoryDocumentUpdatePrompt,
  parseMemoryDocsInitArgs,
  parseMemoryDocsSearchArgs,
  parseMemoryDocsShowArgs,
  parseMemoryDocsUpdateTestArgs,
  parseMemoryDocsVerifyArgs,
  sanitizeMemoryDocumentMarkdown,
  searchMemoryDocuments,
  type MemoryDocumentRepository
} from "../src/modules/memoryDocuments";
import {
  StructuredOutputParseError,
  type EmbedTextInput,
  type EmbedTextOutput,
  type GenerateStructuredInput,
  type GenerateTextInput,
  type GenerateTextOutput,
  type ModelProvider
} from "../src/modules/models";

const fakeDb = {} as Queryable;

test("memory document templates contain the required four documents and sections", () => {
  assert.deepEqual(DEFAULT_MEMORY_DOCUMENTS.map((document) => document.slug), [
    "personal_persona_memory",
    "founder_persona_memory",
    "cosmicq_progress_memory",
    "current_working_memory"
  ]);

  for (const document of DEFAULT_MEMORY_DOCUMENTS) {
    assert.match(document.mainText, /^# /u);
    assert.match(document.mainText, /## Last Updated/u);
  }
});

test("memory document service initializes exactly four docs and does not duplicate", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });

  const first = await service.initDefaultMemoryDocuments();
  const second = await service.initDefaultMemoryDocuments();

  assert.equal(first.length, 4);
  assert.equal(second.length, 4);
  assert.equal(repository.documents.length, 4);
  assert.equal(repository.versions.length, 4);
  assert.equal(repository.documents[0]?.ownerId, "cosmicq_founder");
});

test("memory document service gets by type, updates text, creates version, and logs update", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();

  const before = await service.getMemoryDocumentForContext("current_working");
  const updated = await service.updateMemoryDocument(
    "current_working",
    `${before?.mainText}\n- New active commitment.`,
    "Added active commitment.",
    "conversation-1",
    ["message-1", "message-2"]
  );
  const log = await service.createUpdateLog({
    conversationId: "conversation-1",
    status: "updated",
    memoryTypesConsidered: ["current_working"],
    memoryTypesUpdated: ["current_working"],
    updateSummary: "Updated current working memory."
  });

  assert.ok(before);
  assert.equal(updated.versionNumber, 2);
  assert.equal(updated.document.mainText.includes("New active commitment"), true);
  assert.equal(repository.versions.filter((version) => version.memoryDocumentId === before?.id).length, 2);
  assert.equal(log.status, "updated");
  assert.equal((await service.listUpdateLogsForConversation("conversation-1")).length, 1);
});

test("memory document verification reports all default docs", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();

  const verification = await service.verifyMemoryDocuments();

  assert.equal(verification.ready, true);
  assert.equal(verification.documents.length, 4);
  assert.equal(verification.missingCount, 0);
  assert.equal(verification.documents.every((document) => document.versionCount === 1), true);
});

test("memory document prompt includes conversation, memory docs, and conservative rules", () => {
  const prompt = buildMemoryDocumentUpdatePrompt({
    conversationId: "conversation-1",
    latestMessages: [{ id: "message-1", role: "user", content: "I'll finish the investor narrative tonight." }],
    currentMemoryDocuments: [makeDocument({ memoryType: "current_working", slug: "current_working_memory" })]
  });

  assert.match(prompt, /Return strict JSON only/);
  assert.match(prompt, /Do not store random small talk/);
  assert.match(prompt, /Do not preserve stale tactical menus/);
  assert.match(prompt, /current_working_memory/);
  assert.match(prompt, /investor narrative/);
});

test("memory document update sanitizer removes stale current-working menus", () => {
  const sanitized = sanitizeMemoryDocumentMarkdown("current_working", [
    "# Current Working Memory",
    "",
    "## Open Loops",
    "- Product: segment fixed to Teachers (9-12). Select JTBD wedge (Content | Assess | TutorOps | Comm).",
    "- Ask for one-word JTBD wedge selection.",
    "- Keep simple conversation lightweight."
  ].join("\n"));

  assert.doesNotMatch(sanitized, /Content \| Assess|TutorOps|one-word|segment fixed/u);
  assert.match(sanitized, /Keep simple conversation lightweight/);
});

test("memory document update service updates current_working from active commitment/advice", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider({
      status: "updated",
      updates: [makeRawUpdate("current_working", "# Current Working Memory\n\n## Current Priority\n- Finish investor narrative.\n\n## Current Bottleneck\n\n## Active Problems\n\n## Recent Sama Advice\n- Send it tonight.\n\n## Active Commitments\n- Finish investor narrative tonight.\n\n## Execution Status\n\n## What Is Working\n\n## What Is Not Working\n\n## Open Loops\n\n## Next Actions\n- Send to one person.\n\n## Last Updated")],
      global_summary: "Updated active commitment and advice."
    })
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-1",
    latestMessages: [{ id: "message-1", role: "user", content: "I'll finish the investor narrative tonight." }],
    sourceMessageIds: ["message-1"],
    apply: true
  });

  assert.equal(result.status, "updated");
  assert.deepEqual(result.memoryTypesUpdated, ["current_working"]);
  assert.equal(result.versionIds.length, 1);
  assert.match(repository.documents.find((document) => document.memoryType === "current_working")?.mainText ?? "", /Finish investor narrative/);
});

test("memory document update service deterministically stores identity onboarding without model invention", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider(new Error("model should not be called for deterministic onboarding"))
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-identity",
    latestMessages: [{
      id: "message-1",
      role: "user",
      content: "I'm Khetesh building Cosmic Q to build learning layer for humanity in the age of Intelligence."
    }],
    sourceMessageIds: ["message-1"],
    apply: true
  });

  assert.equal(result.status, "updated");
  assert.deepEqual(result.memoryTypesUpdated, ["personal_persona", "cosmicq_progress", "current_working"]);
  assert.match(repository.documents.find((document) => document.memoryType === "personal_persona")?.mainText ?? "", /User name: Khetesh/);
  assert.match(repository.documents.find((document) => document.memoryType === "cosmicq_progress")?.mainText ?? "", /learning layer for humanity in the age of Intelligence/);
  assert.match(repository.documents.find((document) => document.memoryType === "current_working")?.mainText ?? "", /future mentoring grounded in that context|Sama Mentor grounded in that work/);
  assert.equal(repository.logs[0]?.metadataJson.deterministic_identity_onboarding, true);
});

test("memory document update service deterministically stores one-question cadence", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const personal = repository.documents.find((document) => document.memoryType === "personal_persona");
  if (personal) {
    personal.mainText = personal.mainText.replace(
      "## Communication Preferences",
      "## Communication Preferences\n- Explicitly requests one question at a time; prefers constrained choices and a one-word reply when scoping (e.g., product/users/fundraising/hiring)."
    );
  }
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider(new Error("model should not be called for deterministic cadence preference"))
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-cadence",
    latestMessages: [{ id: "message-1", role: "user", content: "fk. ask me one question at a time" }],
    sourceMessageIds: ["message-1"],
    apply: true
  });
  const updatedPersonal = repository.documents.find((document) => document.memoryType === "personal_persona")?.mainText ?? "";

  assert.equal(result.status, "updated");
  assert.ok(result.memoryTypesUpdated.includes("personal_persona"));
  assert.match(updatedPersonal, /ask one focused question at a time/);
  assert.doesNotMatch(updatedPersonal, /one-word reply|constrained choices|product\/users\/fundraising\/hiring/u);
});

test("memory document update service updates cosmicq_progress and founder_persona from meaningful signals", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider({
      status: "updated",
      updates: [
        makeRawUpdate("cosmicq_progress", "# Cosmic Q Progress Memory\n\n## Vision\n\n## Product\n- Cosmic Q is being tested as a founder positioning tool.\n\n## Users and Customer Segments\n- Founders.\n\n## Wedge and Positioning\n- Investor narrative wedge.\n\n## Market\n\n## Team and Hiring\n\n## Fundraising and Investors\n\n## Roadmap\n\n## Major Decisions\n\n## Progress and Learnings\n\n## Risks\n\n## Open Questions\n\n## Last Updated"),
        makeRawUpdate("founder_persona", "# Founder Persona Memory\n\n## Core Founder Traits\n\n## Beliefs and Worldview\n\n## Ambition Pattern\n\n## Execution Pattern\n\n## Strategic Judgment\n\n## Storytelling and Fundraising\n\n## Ruthlessness and Speed\n\n## Strengths\n\n## Weaknesses and Blindspots\n- Changes positioning too often before external feedback.\n\n## Repeated Patterns\n- Positioning drift.\n\n## Open Questions\n\n## Last Updated")
      ],
      global_summary: "Updated company progress and founder pattern."
    })
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-2",
    latestMessages: [{ role: "user", content: "Cosmic Q is now aimed at founders who need sharper positioning." }],
    apply: true
  });

  assert.deepEqual(result.memoryTypesUpdated, ["cosmicq_progress", "founder_persona"]);
});

test("memory document update service avoids personal_persona update from weak one-off signal", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider({
      status: "no_change",
      updates: [{
        memory_type: "personal_persona",
        should_update: false,
        updated_markdown: "",
        change_summary: "One-off emotion is not durable enough.",
        confidence_score: 0.4
      }],
      global_summary: "No durable personal memory."
    })
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-3",
    latestMessages: [{ role: "user", content: "I'm randomly tired today." }],
    apply: true
  });

  assert.equal(result.status, "no_change");
  assert.deepEqual(result.memoryTypesUpdated, []);
});

test("memory document update service no_change when nothing useful changed", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider({
      status: "no_change",
      updates: [],
      global_summary: "No useful memory changes."
    })
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-4",
    latestMessages: [{ role: "user", content: "Thanks." }],
    apply: true
  });

  assert.equal(result.status, "no_change");
  assert.equal(repository.logs[0]?.status, "no_change");
});

test("memory document update service fails open and logs structured JSON failures", async () => {
  const repository = new InMemoryMemoryDocumentRepository();
  const service = new MemoryDocumentService({ db: fakeDb, repository });
  await service.initDefaultMemoryDocuments();
  const updater = new MemoryDocumentUpdateService({
    db: fakeDb,
    memoryDocumentService: service,
    modelProvider: new FakeModelProvider(new StructuredOutputParseError("Bad JSON", {
      rawText: "not-json",
      rawTextPreview: "not-json",
      component: "memory_document_update"
    }))
  });

  const result = await updater.processConversationForMemoryDocuments({
    conversationId: "conversation-5",
    latestMessages: [{ role: "user", content: "Important update." }],
    apply: true
  });

  assert.equal(result.status, "failed_open");
  assert.equal(repository.logs[0]?.status, "failed_open");
  assert.match(repository.logs[0]?.errorMessage ?? "", /StructuredOutputParseError/);
});

test("memory document CLIs parse supported flags", () => {
  assert.equal(parseMemoryDocsInitArgs(["--owner-id=owner-1"]).ownerId, "owner-1");
  assert.equal(parseMemoryDocsVerifyArgs(["--conversation-id=conversation-1"]).conversationId, "conversation-1");
  assert.equal(parseMemoryDocsShowArgs(["--type=current_working"]).type, "current_working");
  assert.equal(parseMemoryDocsSearchArgs(["--query=Zendesk"]).query, "Zendesk");
  assert.equal(parseMemoryDocsUpdateTestArgs(["--conversation-id=conversation-1", "--no-model"]).noModel, true);
  assert.equal(parseMemoryDocsUpdateTestArgs([]).conversationId, undefined);
});

test("memory document search finds matches by query", () => {
  const matches = searchMemoryDocuments([
    makeDocument({
      title: "Current Working",
      slug: "current_working_memory",
      memoryType: "current_working",
      mainText: "# Current\n\n## Notes\nNo polluted examples here."
    }),
    makeDocument({
      title: "Cosmic Q",
      slug: "cosmicq_progress_memory",
      memoryType: "cosmicq_progress",
      mainText: "# Cosmic Q\n\n## Vision\nCosmic Q is a learning layer."
    })
  ], "learning layer");

  assert.equal(matches.length, 1);
  assert.equal(matches[0]?.slug, "cosmicq_progress_memory");
});

class FakeModelProvider implements ModelProvider {
  public readonly name = "fake-memory-docs";

  public constructor(private readonly output: unknown) {}

  public async generateText(_input: GenerateTextInput): Promise<GenerateTextOutput> {
    return { text: "" };
  }

  public async generateStructured<T>(_input: GenerateStructuredInput): Promise<{ data: T; rawText: string }> {
    if (this.output instanceof Error) {
      throw this.output;
    }

    return {
      data: this.output as T,
      rawText: JSON.stringify(this.output)
    };
  }

  public async embedText(_input: EmbedTextInput): Promise<EmbedTextOutput> {
    return { embedding: [], model: "fake" };
  }
}

class InMemoryMemoryDocumentRepository implements MemoryDocumentRepository {
  public documents: MemoryDocument[] = [];

  public versions: MemoryDocumentVersion[] = [];

  public logs: MemoryUpdateLog[] = [];

  public async createMemoryDocument(_db: Queryable, input: CreateMemoryDocumentInput): Promise<MemoryDocument> {
    const document = makeDocument({
      id: `memory-doc-${this.documents.length + 1}`,
      ownerId: input.ownerId ?? "cosmicq_founder",
      memoryType: input.memoryType,
      title: input.title,
      slug: input.slug,
      mainText: input.mainText,
      status: input.status ?? "active",
      rawMetadataJson: input.rawMetadataJson ?? {}
    });
    this.documents.push(document);
    return document;
  }

  public async getMemoryDocumentBySlug(_db: Queryable, slug: string): Promise<MemoryDocument | null> {
    return this.documents.find((document) => document.slug === slug) ?? null;
  }

  public async getMemoryDocumentsByOwner(_db: Queryable, ownerId = "cosmicq_founder"): Promise<MemoryDocument[]> {
    return this.documents.filter((document) => document.ownerId === ownerId);
  }

  public async getActiveMemoryDocuments(_db: Queryable, ownerId = "cosmicq_founder"): Promise<MemoryDocument[]> {
    return this.documents.filter((document) => document.ownerId === ownerId && document.status === "active");
  }

  public async getMemoryDocumentByType(_db: Queryable, memoryType: MemoryDocumentType, ownerId = "cosmicq_founder"): Promise<MemoryDocument | null> {
    return this.documents.find((document) => document.ownerId === ownerId && document.memoryType === memoryType && document.status === "active") ?? null;
  }

  public async updateMemoryDocumentText(_db: Queryable, id: string, input: { mainText: string; rawMetadataJson?: Record<string, unknown> }): Promise<MemoryDocument | null> {
    const document = this.documents.find((candidate) => candidate.id === id);

    if (!document) {
      return null;
    }

    document.mainText = input.mainText;
    document.rawMetadataJson = input.rawMetadataJson ?? document.rawMetadataJson;
    document.updatedAt = new Date("2024-01-02T00:00:00Z");
    return document;
  }

  public async createMemoryDocumentVersion(_db: Queryable, input: CreateMemoryDocumentVersionInput): Promise<MemoryDocumentVersion> {
    const version: MemoryDocumentVersion = {
      id: `version-${this.versions.length + 1}`,
      memoryDocumentId: input.memoryDocumentId,
      versionNumber: input.versionNumber,
      mainText: input.mainText,
      changeSummary: input.changeSummary ?? null,
      sourceConversationId: input.sourceConversationId ?? null,
      sourceMessageIds: input.sourceMessageIds ?? [],
      createdAt: new Date("2024-01-01T00:00:00Z")
    };
    this.versions.push(version);
    return version;
  }

  public async getLatestVersionNumber(_db: Queryable, memoryDocumentId: string): Promise<number> {
    return Math.max(0, ...this.versions
      .filter((version) => version.memoryDocumentId === memoryDocumentId)
      .map((version) => version.versionNumber));
  }

  public async listMemoryDocumentVersions(_db: Queryable, memoryDocumentId: string): Promise<MemoryDocumentVersion[]> {
    return this.versions.filter((version) => version.memoryDocumentId === memoryDocumentId);
  }

  public async createMemoryUpdateLog(_db: Queryable, input: CreateMemoryUpdateLogInput): Promise<MemoryUpdateLog> {
    const log: MemoryUpdateLog = {
      id: `log-${this.logs.length + 1}`,
      conversationId: input.conversationId ?? null,
      status: input.status,
      memoryTypesConsidered: input.memoryTypesConsidered ?? [],
      memoryTypesUpdated: input.memoryTypesUpdated ?? [],
      updateSummary: input.updateSummary ?? null,
      errorMessage: input.errorMessage ?? null,
      rawModelOutput: input.rawModelOutput ?? null,
      metadataJson: input.metadataJson ?? {},
      createdAt: new Date("2024-01-01T00:00:00Z")
    };
    this.logs.push(log);
    return log;
  }

  public async listMemoryUpdateLogsForConversation(_db: Queryable, conversationId: string): Promise<MemoryUpdateLog[]> {
    return this.logs.filter((log) => log.conversationId === conversationId);
  }
}

function makeRawUpdate(memoryType: MemoryDocumentType, updatedMarkdown: string): Record<string, unknown> {
  return {
    memory_type: memoryType,
    should_update: true,
    updated_markdown: updatedMarkdown,
    change_summary: `Updated ${memoryType}.`,
    confidence_score: 0.9
  };
}

function makeDocument(overrides: Partial<MemoryDocument> = {}): MemoryDocument {
  const now = new Date("2024-01-01T00:00:00Z");
  const memoryType = overrides.memoryType ?? "current_working";

  return {
    id: overrides.id ?? "memory-doc-1",
    ownerId: overrides.ownerId ?? "cosmicq_founder",
    memoryType,
    title: overrides.title ?? `${memoryType} title`,
    slug: overrides.slug ?? `${memoryType}_memory`,
    mainText: overrides.mainText ?? `# ${memoryType}\n\n## Last Updated\n`,
    status: overrides.status ?? "active",
    rawMetadataJson: overrides.rawMetadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}
