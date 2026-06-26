import test from "node:test";
import assert from "node:assert/strict";

import type { CreateMemoryInput, Memory, UpdateMemoryInput } from "../src/db/repositories/memory";
import type { Queryable } from "../src/db/repositories/types";
import { MemoryService, type MemoryRepository } from "../src/modules/memory";

const fakeDb = {} as Queryable;

test("memory service creates memory", async () => {
  const repository = new InMemoryMemoryRepository();
  const service = new MemoryService({ db: fakeDb, repository });

  const memory = await service.createMemory({
    memoryType: "cosmicq_company",
    title: "Cosmic Q wedge",
    content: "Cosmic Q focuses on AI-native founders."
  });

  assert.equal(memory.id, "memory-1");
  assert.equal(repository.memories.length, 1);
});

test("memory service updates memory", async () => {
  const repository = new InMemoryMemoryRepository([makeMemory({ id: "memory-1", title: "Old" })]);
  const service = new MemoryService({ db: fakeDb, repository });

  const updated = await service.updateMemory("memory-1", { title: "New" });

  assert.equal(updated?.title, "New");
});

test("memory service lists by type and active memory", async () => {
  const repository = new InMemoryMemoryRepository([
    makeMemory({ id: "memory-1", memoryType: "belief", status: "active" }),
    makeMemory({ id: "memory-2", memoryType: "belief", status: "outdated" }),
    makeMemory({ id: "memory-3", memoryType: "preference", status: "active" })
  ]);
  const service = new MemoryService({ db: fakeDb, repository });

  assert.equal((await service.listMemoryByType("belief")).length, 2);
  assert.equal((await service.listActiveMemory()).length, 2);
  assert.equal((await service.listActiveMemoryByType("belief")).length, 1);
});

test("memory service marks memory outdated", async () => {
  const repository = new InMemoryMemoryRepository([makeMemory({ id: "memory-1", status: "active" })]);
  const service = new MemoryService({ db: fakeDb, repository });

  const updated = await service.markMemoryOutdated("memory-1");

  assert.equal(updated?.status, "outdated");
});

test("memory service searches title and content", async () => {
  const repository = new InMemoryMemoryRepository([
    makeMemory({ id: "memory-1", title: "Positioning avoidance", content: "Founder avoids positioning decisions.", importanceScore: 7 }),
    makeMemory({ id: "memory-2", title: "Coffee", content: "Likes coffee.", importanceScore: 10 })
  ]);
  const service = new MemoryService({ db: fakeDb, repository });

  const results = await service.searchMemory("positioning", { limit: 5 });

  assert.equal(results.length, 1);
  assert.equal(results[0]?.id, "memory-1");
});

test("memory service builds context summary", async () => {
  const repository = new InMemoryMemoryRepository([
    makeMemory({ id: "memory-1", memoryType: "cosmicq_company", title: "Vision", content: "Founder OS.", importanceScore: 9 }),
    makeMemory({ id: "memory-2", memoryType: "blindspot", title: "Avoidance", content: "Avoids positioning.", importanceScore: 8 })
  ]);
  const service = new MemoryService({ db: fakeDb, repository });

  const summary = await service.getMemorySummaryForContext({ memoryTypes: ["cosmicq_company", "blindspot"] });

  assert.match(summary, /## cosmicq_company/);
  assert.match(summary, /Vision: Founder OS/);
  assert.match(summary, /## blindspot/);
});

class InMemoryMemoryRepository implements MemoryRepository {
  public memories: Memory[];

  public constructor(memories: Memory[] = []) {
    this.memories = memories;
  }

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

    Object.assign(memory, {
      memoryType: input.memoryType ?? memory.memoryType,
      title: input.title ?? memory.title,
      content: input.content ?? memory.content,
      importanceScore: input.importanceScore ?? memory.importanceScore,
      confidenceScore: input.confidenceScore ?? memory.confidenceScore,
      status: input.status ?? memory.status,
      sourceConversationId: input.sourceConversationId ?? memory.sourceConversationId,
      metadataJson: input.metadataJson ?? memory.metadataJson,
      updatedAt: new Date("2024-01-02T00:00:00Z")
    });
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

function makeMemory(overrides: Partial<Memory> = {}): Memory {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "memory-1",
    memoryType: overrides.memoryType ?? "belief",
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
