import test from "node:test";
import assert from "node:assert/strict";

import type { PersonaSourceChunkRow } from "../src/db/repositories/personaSourceChunks";
import type { Queryable } from "../src/db/repositories/types";
import { PERSONA_CATEGORIES, PersonaSourceSelector } from "../src/modules/persona";

const fakeDb = {} as Queryable;

test("source selector prefers include_in_corpus yes", async () => {
  const selector = makeSelector([
    makeChunk({ chunkId: "maybe", sourceId: "source-maybe", includeInCorpus: "maybe", relevanceScore: 10 }),
    makeChunk({ chunkId: "yes", sourceId: "source-yes", includeInCorpus: "yes", relevanceScore: 1 })
  ]);

  const selected = await selector.selectChunks(PERSONA_CATEGORIES.sama_founder_advice, 1);

  assert.equal(selected[0]?.chunkId, "yes");
});

test("source selector prefers higher relevance score when other signals match", async () => {
  const selector = makeSelector([
    makeChunk({ chunkId: "low", sourceId: "source-low", relevanceScore: 3, topicTags: ["founders"] }),
    makeChunk({ chunkId: "high", sourceId: "source-high", relevanceScore: 9, topicTags: ["founders"] })
  ]);

  const selected = await selector.selectChunks(PERSONA_CATEGORIES.sama_founder_advice, 1);

  assert.equal(selected[0]?.chunkId, "high");
});

test("source selector prefers topic tag matches", async () => {
  const selector = makeSelector([
    makeChunk({ chunkId: "generic", sourceId: "source-generic", topicTags: ["misc"], relevanceScore: 8 }),
    makeChunk({ chunkId: "tagged", sourceId: "source-tagged", topicTags: ["fundraising"], relevanceScore: 1 })
  ]);

  const selected = await selector.selectChunks(PERSONA_CATEGORIES.sama_fundraising, 1);

  assert.equal(selected[0]?.chunkId, "tagged");
  assert.deepEqual(selected[0]?.matchedTopicTags, ["fundraising"]);
});

test("source selector limits chunks per source", async () => {
  const candidates = [
    ...Array.from({ length: 6 }, (_, index) =>
      makeChunk({ chunkId: `same-${index}`, sourceId: "same-source", chunkIndex: index, topicTags: ["founders"] })
    ),
    makeChunk({ chunkId: "other-1", sourceId: "other-source-1", topicTags: ["founders"] }),
    makeChunk({ chunkId: "other-2", sourceId: "other-source-2", topicTags: ["founders"] })
  ];
  const selector = makeSelector(candidates);

  const selected = await selector.selectChunks(PERSONA_CATEGORIES.sama_founder_advice, 8);
  const sameSourceCount = selected.filter((chunk) => chunk.sourceId === "same-source").length;

  assert.equal(sameSourceCount, 2);
});

test("source selector returns source metadata", async () => {
  const selector = makeSelector([
    makeChunk({ chunkId: "metadata", sourceId: "source-metadata", sourceTitle: "Metadata Source" })
  ]);

  const selected = await selector.selectChunks(PERSONA_CATEGORIES.sama_foundational, 1);

  assert.equal(selected[0]?.sourceTitle, "Metadata Source");
  assert.equal(selected[0]?.sourceUrl, "https://example.com/source-metadata");
});

function makeSelector(candidates: PersonaSourceChunkRow[]): PersonaSourceSelector {
  return new PersonaSourceSelector(fakeDb, {
    listChunksForPersonaCategory: async () => candidates
  });
}

function makeChunk(overrides: Partial<PersonaSourceChunkRow>): PersonaSourceChunkRow {
  const sourceId = overrides.sourceId ?? "source-1";

  return {
    chunkId: overrides.chunkId ?? "chunk-1",
    sourceDocumentId: overrides.sourceDocumentId ?? "document-1",
    chunkIndex: overrides.chunkIndex ?? 0,
    chunkText: overrides.chunkText ?? "Founders should focus on users and speed.",
    tokenCountEstimate: overrides.tokenCountEstimate ?? 10,
    chunkMetadataJson: overrides.chunkMetadataJson ?? {},
    sourceId,
    sourceTitle: overrides.sourceTitle ?? `Source ${sourceId}`,
    sourceUrl: overrides.sourceUrl ?? `https://example.com/${sourceId}`,
    sourceName: overrides.sourceName ?? "Example Source",
    authorOrHost: overrides.authorOrHost ?? "Sample Author",
    sourceType: overrides.sourceType ?? "interview",
    primaryOrSecondary: overrides.primaryOrSecondary ?? "primary",
    topicTags: overrides.topicTags ?? ["founders"],
    relevanceScore: overrides.relevanceScore ?? 5,
    includeInCorpus: overrides.includeInCorpus ?? "yes",
    documentContentType: overrides.documentContentType ?? "transcript"
  };
}
