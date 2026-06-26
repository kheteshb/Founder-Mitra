import test from "node:test";
import assert from "node:assert/strict";

import type { ModelProvider } from "../src/modules/models";
import { ModelProviderError } from "../src/modules/models";
import { MemoryExtractionService } from "../src/modules/memory";

test("memory extraction service parses structured model output", async () => {
  const service = new MemoryExtractionService({
    modelProvider: makeModelProvider({
      candidates: [
        {
          memory_type: "cosmicq_company",
          title: "Cosmic Q wedge",
          content: "Cosmic Q focuses on AI-native founders.",
          importance_score: 8,
          confidence_score: 0.9,
          status: "active",
          should_store: true,
          reason: "Useful company positioning.",
          suggested_action: "create"
        }
      ]
    })
  });

  const candidates = await service.extractMemoryCandidates({
    messages: [{ role: "user", content: "Cosmic Q focuses on AI-native founders." }]
  });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.memoryType, "cosmicq_company");
});

test("memory extraction service rejects invalid memory_type", async () => {
  const service = new MemoryExtractionService({
    modelProvider: makeModelProvider({
      candidates: [
        {
          memory_type: "random",
          title: "Bad",
          content: "Bad",
          importance_score: 5,
          confidence_score: 0.8,
          status: "active",
          should_store: true,
          reason: "Bad",
          suggested_action: "create"
        }
      ]
    })
  });

  await assert.rejects(
    () => service.extractMemoryCandidates({ messages: [{ role: "user", content: "Hello" }] }),
    ModelProviderError
  );
});

test("memory extraction service handles empty candidates", async () => {
  const service = new MemoryExtractionService({
    modelProvider: makeModelProvider({ candidates: [] })
  });

  const candidates = await service.extractMemoryCandidates({
    messages: [{ role: "user", content: "Noise." }]
  });

  assert.deepEqual(candidates, []);
});

test("memory extraction service marks low confidence as needs_review", async () => {
  const service = new MemoryExtractionService({
    modelProvider: makeModelProvider({
      candidates: [
        {
          memory_type: "founder_character",
          title: "May avoid conflict",
          content: "Founder may avoid hard conversations.",
          importance_score: 6,
          confidence_score: 0.3,
          status: "active",
          should_store: true,
          reason: "Uncertain pattern.",
          suggested_action: "create"
        }
      ]
    })
  });

  const candidates = await service.extractMemoryCandidates({
    messages: [{ role: "user", content: "Maybe I avoid this." }]
  });

  assert.equal(candidates[0]?.status, "needs_review");
});

function makeModelProvider(output: unknown): ModelProvider {
  return {
    name: "mock",
    generateText: async () => ({ text: "unused" }),
    generateStructured: async <T>() => ({ data: output as T, rawText: JSON.stringify(output) }),
    embedText: async () => ({ embedding: [0.1], model: "mock" })
  };
}
