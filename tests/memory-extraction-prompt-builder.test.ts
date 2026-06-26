import test from "node:test";
import assert from "node:assert/strict";

import { buildMemoryExtractionPrompt, MEMORY_TYPES } from "../src/modules/memory";

test("memory extraction prompt includes allowed memory types", () => {
  const prompt = buildMemoryExtractionPrompt({
    messages: [{ role: "user", content: "Cosmic Q is focused on founders." }]
  });

  for (const type of MEMORY_TYPES) {
    assert.match(prompt, new RegExp(type));
  }
});

test("memory extraction prompt warns against trivial storage and requests strict JSON", () => {
  const prompt = buildMemoryExtractionPrompt({
    messages: [{ role: "user", content: "I like coffee today." }]
  });

  assert.match(prompt, /Do not store trivial temporary emotions/);
  assert.match(prompt, /Return strict JSON only/);
});

test("memory extraction prompt includes existing memories", () => {
  const prompt = buildMemoryExtractionPrompt({
    messages: [{ role: "user", content: "I still avoid positioning." }],
    existingRelevantMemories: [
      {
        id: "memory-1",
        memoryType: "blindspot",
        title: "Positioning avoidance",
        content: "Founder avoids positioning decisions.",
        importanceScore: 8,
        confidenceScore: 0.8,
        status: "active",
        sourceConversationId: null,
        metadataJson: {},
        createdAt: new Date("2024-01-01T00:00:00Z"),
        updatedAt: new Date("2024-01-01T00:00:00Z")
      }
    ]
  });

  assert.match(prompt, /memory-1 \| blindspot \| Positioning avoidance/);
});
