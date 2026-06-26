import test from "node:test";
import assert from "node:assert/strict";

import type { Memory } from "../src/db/repositories/memory";
import type { MemoryCandidate } from "../src/modules/memory";
import { MemoryDeduplicationService } from "../src/modules/memory";

test("dedupe detects same title duplicate", () => {
  const service = new MemoryDeduplicationService();
  const result = service.deduplicate(makeCandidate({ title: "Positioning Avoidance" }), [
    makeMemory({ id: "memory-1", title: "positioning avoidance" })
  ]);

  assert.equal(result.candidate.suggestedAction, "update");
  assert.equal(result.candidate.possibleDuplicateMemoryId, "memory-1");
});

test("dedupe detects same type and similar content", () => {
  const service = new MemoryDeduplicationService();
  const result = service.deduplicate(
    makeCandidate({ content: "Founder avoids positioning decisions repeatedly." }),
    [makeMemory({ id: "memory-1", content: "Founder repeatedly avoids positioning decisions." })]
  );

  assert.equal(result.candidate.suggestedAction, "update");
  assert.equal(result.duplicateMemory?.id, "memory-1");
});

test("dedupe allows unrelated memory", () => {
  const service = new MemoryDeduplicationService();
  const result = service.deduplicate(makeCandidate({ title: "Cosmic Q wedge", memoryType: "cosmicq_company" }), [
    makeMemory({ id: "memory-1", title: "Positioning avoidance", memoryType: "blindspot" })
  ]);

  assert.equal(result.duplicateMemory, undefined);
  assert.equal(result.candidate.suggestedAction, "create");
});

test("dedupe suggests update over create for duplicates", () => {
  const service = new MemoryDeduplicationService();
  const result = service.deduplicate(makeCandidate({ suggestedAction: "create" }), [
    makeMemory({ id: "memory-1", title: "Positioning avoidance" })
  ]);

  assert.equal(result.candidate.suggestedAction, "update");
});

function makeCandidate(overrides: Partial<MemoryCandidate> = {}): MemoryCandidate {
  return {
    memoryType: overrides.memoryType ?? "blindspot",
    title: overrides.title ?? "Positioning avoidance",
    content: overrides.content ?? "Founder avoids positioning decisions.",
    importanceScore: overrides.importanceScore ?? 8,
    confidenceScore: overrides.confidenceScore ?? 0.8,
    status: overrides.status ?? "active",
    shouldStore: overrides.shouldStore ?? true,
    reason: overrides.reason ?? "Useful pattern.",
    suggestedAction: overrides.suggestedAction ?? "create",
    possibleDuplicateMemoryId: overrides.possibleDuplicateMemoryId
  };
}

function makeMemory(overrides: Partial<Memory> = {}): Memory {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "memory-1",
    memoryType: overrides.memoryType ?? "blindspot",
    title: overrides.title ?? "Positioning avoidance",
    content: overrides.content ?? "Founder avoids positioning decisions.",
    importanceScore: overrides.importanceScore ?? 8,
    confidenceScore: overrides.confidenceScore ?? 0.8,
    status: overrides.status ?? "active",
    sourceConversationId: null,
    metadataJson: {},
    createdAt: now,
    updatedAt: now
  };
}
