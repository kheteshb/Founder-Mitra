import test from "node:test";
import assert from "node:assert/strict";

import type { CreateCommitmentInput } from "../src/db/repositories/commitments";
import type { CreateDecisionInput } from "../src/db/repositories/decisions";
import type { CreateMemoryInput, Memory, UpdateMemoryInput } from "../src/db/repositories/memory";
import type { Queryable } from "../src/db/repositories/types";
import type { ModelProvider } from "../src/modules/models";
import type { MemoryRepository, MemorySideEffectRepository } from "../src/modules/memory";
import { MemoryExtractionService } from "../src/modules/memory";

const fakeDb = {} as Queryable;

test("processing flow dry-run creates nothing", async () => {
  const memoryRepository = new InMemoryMemoryRepository();
  const service = makeService({
    memoryRepository,
    output: { candidates: [makeRawCandidate({ memory_type: "cosmicq_company" })] }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "Cosmic Q focuses on founders." }],
    existingRelevantMemories: [],
    dryRun: true
  });

  assert.equal(report.createdCount, 1);
  assert.equal(memoryRepository.memories.length, 0);
});

test("processing flow apply creates useful memory", async () => {
  const memoryRepository = new InMemoryMemoryRepository();
  const service = makeService({
    memoryRepository,
    output: { candidates: [makeRawCandidate({ memory_type: "cosmicq_company" })] }
  });

  const report = await service.processConversationForMemory({
    conversationId: "conversation-1",
    messages: [{ role: "user", content: "Cosmic Q focuses on founders." }],
    existingRelevantMemories: [],
    apply: true,
    sourceMessageId: "message-1"
  });

  assert.equal(report.createdCount, 1);
  assert.equal(memoryRepository.memories.length, 1);
  assert.equal(report.createdMemoryIds[0], "memory-1");
  assert.equal(memoryRepository.memories[0]?.sourceConversationId, "conversation-1");
  assert.deepEqual(memoryRepository.memories[0]?.metadataJson.source_message_ids, ["message-1"]);
  assert.equal(memoryRepository.memories[0]?.metadataJson.created_from_runtime, true);
});

test("processing flow duplicate updates instead of creates", async () => {
  const existing = makeMemory({ id: "memory-1", title: "Positioning avoidance", memoryType: "blindspot" });
  const memoryRepository = new InMemoryMemoryRepository([existing]);
  const service = makeService({
    memoryRepository,
    output: { candidates: [makeRawCandidate({ memory_type: "blindspot", title: "Positioning avoidance" })] }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "I avoid positioning." }],
    existingRelevantMemories: [existing],
    apply: true
  });

  assert.equal(report.createdCount, 0);
  assert.equal(report.updatedCount, 1);
  assert.equal(report.updatedMemoryIds[0], "memory-1");
  assert.equal(memoryRepository.memories.length, 1);
});

test("processing flow commitment candidate creates commitment row", async () => {
  const sideEffects = new InMemorySideEffectRepository();
  const service = makeService({
    sideEffects,
    output: { candidates: [makeRawCandidate({ memory_type: "commitment", title: "Interview five founders" })] }
  });

  await service.processConversationForMemory({
    conversationId: "conversation-1",
    messages: [{ role: "user", content: "I commit to interviewing five founders." }],
    existingRelevantMemories: [],
    apply: true,
    sourceMessageId: "message-1"
  });

  assert.equal(sideEffects.commitments.length, 1);
  assert.equal(sideEffects.commitments[0]?.title, "Interview five founders");
  assert.equal(sideEffects.commitments[0]?.createdFromMessageId, "message-1");
  assert.equal(sideEffects.commitments[0]?.metadataJson?.source_conversation_id, "conversation-1");
});

test("processing flow duplicate commitment updates memory without duplicate commitment row", async () => {
  const existing = makeMemory({ id: "memory-1", memoryType: "commitment", title: "Finish investor narrative" });
  const memoryRepository = new InMemoryMemoryRepository([existing]);
  const sideEffects = new InMemorySideEffectRepository();
  const service = makeService({
    memoryRepository,
    sideEffects,
    output: { candidates: [makeRawCandidate({ memory_type: "commitment", title: "Finish investor narrative" })] }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "I'll finish the investor narrative tonight." }],
    existingRelevantMemories: [existing],
    apply: true,
    sourceMessageId: "message-1"
  });

  assert.equal(report.updatedCount, 1);
  assert.equal(sideEffects.commitments.length, 0);
});

test("processing flow vague commitment due date remains metadata instead of due_at", async () => {
  const sideEffects = new InMemorySideEffectRepository();
  const service = makeService({
    sideEffects,
    output: {
      candidates: [
        makeRawCandidate({
          memory_type: "commitment",
          title: "Finish investor narrative",
          content: "Founder committed to finishing the investor narrative tonight."
        })
      ]
    }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "I'll finish the investor narrative tonight." }],
    existingRelevantMemories: [],
    apply: true
  });

  assert.equal(report.commitmentsCreatedCount, 1);
  assert.equal(sideEffects.commitments[0]?.dueAt, undefined);
  assert.equal(sideEffects.commitments[0]?.metadataJson?.vague_due_date, "tonight");
});

test("processing flow decision candidate creates decision row", async () => {
  const sideEffects = new InMemorySideEffectRepository();
  const service = makeService({
    sideEffects,
    output: { candidates: [makeRawCandidate({ memory_type: "decision", title: "Choose founder OS wedge" })] }
  });

  await service.processConversationForMemory({
    messages: [{ role: "user", content: "We decided Cosmic Q should focus on a founder OS wedge." }],
    existingRelevantMemories: [],
    apply: true,
    sourceMessageId: "message-1"
  });

  assert.equal(sideEffects.decisions.length, 1);
  assert.equal(sideEffects.decisions[0]?.title, "Choose founder OS wedge");
  assert.equal(sideEffects.decisions[0]?.status, "decided");
  assert.equal(sideEffects.decisions[0]?.createdFromMessageId, "message-1");
});

test("processing flow duplicate decision updates memory without duplicate decision row", async () => {
  const existing = makeMemory({ id: "memory-1", memoryType: "decision", title: "Choose founder OS wedge" });
  const memoryRepository = new InMemoryMemoryRepository([existing]);
  const sideEffects = new InMemorySideEffectRepository();
  const service = makeService({
    memoryRepository,
    sideEffects,
    output: { candidates: [makeRawCandidate({ memory_type: "decision", title: "Choose founder OS wedge" })] }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "We decided to keep founder OS as the wedge." }],
    existingRelevantMemories: [existing],
    apply: true
  });

  assert.equal(report.updatedCount, 1);
  assert.equal(sideEffects.decisions.length, 0);
});

test("processing flow updates Cosmic Q memory on same company topic", async () => {
  const existing = makeMemory({
    id: "memory-1",
    memoryType: "cosmicq_company",
    title: "Cosmic Q positioning",
    content: "Cosmic Q is positioned broadly."
  });
  const memoryRepository = new InMemoryMemoryRepository([existing]);
  const service = makeService({
    memoryRepository,
    output: {
      candidates: [
        makeRawCandidate({
          memory_type: "cosmicq_company",
          title: "Cosmic Q positioning update",
          content: "Cosmic Q positioning is now focused on AI-native founders."
        })
      ]
    }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "Cosmic Q positioning is now focused on AI-native founders." }],
    existingRelevantMemories: [existing],
    apply: true
  });

  assert.equal(report.updatedCount, 1);
  assert.equal(memoryRepository.memories.length, 1);
  assert.match(memoryRepository.memories[0]?.content ?? "", /AI-native founders/);
});

test("processing flow updates active current_state memory instead of creating many records", async () => {
  const existing = makeMemory({ id: "memory-1", memoryType: "current_state", title: "Current bottleneck" });
  const memoryRepository = new InMemoryMemoryRepository([existing]);
  const service = makeService({
    memoryRepository,
    output: {
      candidates: [
        makeRawCandidate({
          memory_type: "current_state",
          title: "Current priority",
          content: "Founder is focused on user calls this week."
        })
      ]
    }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "My active bottleneck is user calls." }],
    existingRelevantMemories: [existing],
    apply: true
  });

  assert.equal(report.updatedCount, 1);
  assert.equal(memoryRepository.memories.length, 1);
});

test("processing flow ignores trivial emotion candidates", async () => {
  const memoryRepository = new InMemoryMemoryRepository();
  const service = makeService({
    memoryRepository,
    output: {
      candidates: [
        makeRawCandidate({
          memory_type: "current_state",
          title: "Temporary frustration",
          content: "Founder felt annoyed briefly.",
          should_store: false,
          reason: "Trivial temporary emotion."
        })
      ]
    }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "Ugh, annoying day." }],
    existingRelevantMemories: [],
    apply: true
  });

  assert.equal(report.ignoredCount, 1);
  assert.equal(memoryRepository.memories.length, 0);
});

test("processing flow can create meaningful blindspot memory", async () => {
  const memoryRepository = new InMemoryMemoryRepository();
  const service = makeService({
    memoryRepository,
    output: {
      candidates: [
        makeRawCandidate({
          memory_type: "blindspot",
          title: "Avoids user calls",
          content: "Founder repeatedly avoids user calls when positioning is unclear.",
          importance_score: 8
        })
      ]
    }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "I avoided user calls again this week." }],
    existingRelevantMemories: [],
    apply: true
  });

  assert.equal(report.createdCount, 1);
  assert.equal(memoryRepository.memories[0]?.memoryType, "blindspot");
});

test("processing flow marks weak blindspot signal needs_review", async () => {
  const memoryRepository = new InMemoryMemoryRepository();
  const service = makeService({
    memoryRepository,
    output: {
      candidates: [
        makeRawCandidate({
          memory_type: "blindspot",
          title: "Possible user call avoidance",
          content: "Founder may be avoiding user calls.",
          confidence_score: 0.4,
          status: "active"
        })
      ]
    }
  });

  const report = await service.processConversationForMemory({
    messages: [{ role: "user", content: "I skipped one user call." }],
    existingRelevantMemories: [],
    apply: true
  });

  assert.equal(report.needsReviewCount, 1);
  assert.equal(memoryRepository.memories[0]?.status, "needs_review");
});

class InMemoryMemoryRepository implements MemoryRepository {
  public memories: Memory[];

  public constructor(memories: Memory[] = []) {
    this.memories = [...memories];
  }

  public async createMemory(_db: Queryable, input: CreateMemoryInput): Promise<Memory> {
    const memory = makeMemory({
      id: `memory-${this.memories.length + 1}`,
      memoryType: input.memoryType,
      title: input.title,
      content: input.content,
      importanceScore: input.importanceScore,
      confidenceScore: input.confidenceScore,
      status: input.status,
      sourceConversationId: input.sourceConversationId,
      metadataJson: input.metadataJson
    });
    this.memories.push(memory);
    return memory;
  }

  public async updateMemory(_db: Queryable, id: string, input: UpdateMemoryInput): Promise<Memory | null> {
    const memory = this.memories.find((candidate) => candidate.id === id);

    if (!memory) {
      return null;
    }

    memory.title = input.title ?? memory.title;
    memory.content = input.content ?? memory.content;
    memory.status = input.status ?? memory.status;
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

class InMemorySideEffectRepository implements MemorySideEffectRepository {
  public commitments: CreateCommitmentInput[] = [];

  public decisions: CreateDecisionInput[] = [];

  public async createCommitment(_db: Queryable, input: CreateCommitmentInput): Promise<void> {
    this.commitments.push(input);
  }

  public async createDecision(_db: Queryable, input: CreateDecisionInput): Promise<void> {
    this.decisions.push(input);
  }
}

function makeService(options: {
  output: unknown;
  memoryRepository?: MemoryRepository;
  sideEffects?: MemorySideEffectRepository;
}): MemoryExtractionService {
  return new MemoryExtractionService({
    db: fakeDb,
    modelProvider: makeModelProvider(options.output),
    memoryRepository: options.memoryRepository ?? new InMemoryMemoryRepository(),
    sideEffectRepository: options.sideEffects ?? new InMemorySideEffectRepository()
  });
}

function makeModelProvider(output: unknown): ModelProvider {
  return {
    name: "mock",
    generateText: async () => ({ text: "unused" }),
    generateStructured: async <T>() => ({ data: output as T, rawText: JSON.stringify(output) }),
    embedText: async () => ({ embedding: [0.1], model: "mock" })
  };
}

function makeRawCandidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    memory_type: "cosmicq_company",
    title: "Cosmic Q wedge",
    content: "Cosmic Q focuses on AI-native solo founders.",
    importance_score: 8,
    confidence_score: 0.9,
    status: "active",
    should_store: true,
    reason: "Durable company context.",
    suggested_action: "create",
    ...overrides
  };
}

function makeMemory(overrides: Partial<Memory> = {}): Memory {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "memory-1",
    memoryType: overrides.memoryType ?? "cosmicq_company",
    title: overrides.title ?? "Cosmic Q wedge",
    content: overrides.content ?? "Cosmic Q focuses on AI-native solo founders.",
    importanceScore: overrides.importanceScore ?? 8,
    confidenceScore: overrides.confidenceScore ?? 0.9,
    status: overrides.status ?? "active",
    sourceConversationId: overrides.sourceConversationId ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: now,
    updatedAt: now
  };
}
