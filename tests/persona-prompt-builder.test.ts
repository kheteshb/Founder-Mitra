import test from "node:test";
import assert from "node:assert/strict";

import type { SelectedPersonaChunk } from "../src/modules/persona";
import { buildPersonaGenerationPrompt, PERSONA_CATEGORIES } from "../src/modules/persona";

test("prompt builder includes category purpose and source chunks", () => {
  const prompt = buildPersonaGenerationPrompt(PERSONA_CATEGORIES.sama_ambition, [makeSelectedChunk()]);

  assert.match(prompt, /Purpose: Massive ambition/);
  assert.match(prompt, /source_id: source-1/);
  assert.match(prompt, /think bigger/);
});

test("prompt builder requires source IDs and forbids fabrication", () => {
  const prompt = buildPersonaGenerationPrompt(PERSONA_CATEGORIES.sama_ambition, [makeSelectedChunk()]);

  assert.match(prompt, /supporting source IDs/i);
  assert.match(prompt, /Do not fabricate claims/);
  assert.match(prompt, /Use only the provided source chunks/);
});

test("prompt builder requests required markdown sections", () => {
  const prompt = buildPersonaGenerationPrompt(PERSONA_CATEGORIES.sama_ambition, [makeSelectedChunk()]);

  for (const section of [
    "## Purpose",
    "## Core Claims",
    "## Behavioral Patterns",
    "## Do Rules",
    "## Don't Rules",
    "## Situation Triggers",
    "## Contradictions / Tensions",
    "## Source Evidence",
    "## Confidence Notes"
  ]) {
    assert.match(prompt, new RegExp(section.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")));
  }
});

function makeSelectedChunk(): SelectedPersonaChunk {
  return {
    chunkId: "chunk-1",
    sourceDocumentId: "document-1",
    chunkIndex: 0,
    chunkText: "Sam says founders should think bigger and avoid small goals.",
    tokenCountEstimate: 12,
    chunkMetadataJson: {},
    sourceId: "source-1",
    sourceTitle: "Ambition Source",
    sourceUrl: "https://example.com/ambition",
    sourceName: "Example",
    authorOrHost: "Sample",
    sourceType: "essay",
    primaryOrSecondary: "primary",
    topicTags: ["ambition"],
    relevanceScore: 9,
    includeInCorpus: "yes",
    documentContentType: "essay",
    selectionScore: 100,
    matchedTopicTags: ["ambition"]
  };
}
