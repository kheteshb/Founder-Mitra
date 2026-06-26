import test from "node:test";
import assert from "node:assert/strict";

import { chunkSourceDocumentText, countWords } from "../src/modules/sources";

test("chunker handles very short text", () => {
  const chunks = chunkSourceDocumentText("Short paragraph only.", {
    sourceId: "source-1",
    contentType: "essay",
    targetWords: 100,
    overlapWords: 10
  });

  assert.equal(chunks.length, 1);
  assert.equal(chunks[0]?.chunkIndex, 0);
  assert.equal(chunks[0]?.text, "Short paragraph only.");
});

test("chunker preserves order and avoids paragraph splits when possible", () => {
  const text = [
    "Paragraph one has a few useful words.",
    "Paragraph two has a few useful words.",
    "Paragraph three has a few useful words."
  ].join("\n\n");
  const chunks = chunkSourceDocumentText(text, {
    sourceId: "source-1",
    contentType: "transcript",
    targetWords: 8,
    overlapWords: 0
  });

  assert.equal(chunks.length, 3);
  assert.match(chunks[0]?.text ?? "", /Paragraph one/);
  assert.match(chunks[1]?.text ?? "", /Paragraph two/);
  assert.match(chunks[2]?.text ?? "", /Paragraph three/);
  assert.deepEqual(chunks.map((chunk) => chunk.chunkIndex), [0, 1, 2]);
});

test("chunker includes overlap when configured", () => {
  const text = [
    "alpha beta gamma delta",
    "epsilon zeta eta theta",
    "iota kappa lambda mu"
  ].join("\n\n");
  const chunks = chunkSourceDocumentText(text, {
    sourceId: "source-1",
    contentType: "notes",
    targetWords: 6,
    overlapWords: 2
  });

  assert.ok(chunks.length > 1);
  assert.match(chunks[1]?.text ?? "", /^gamma delta/);
});

test("chunker splits one very long paragraph", () => {
  const text = Array.from({ length: 25 }, (_, index) => `word${index}`).join(" ");
  const chunks = chunkSourceDocumentText(text, {
    sourceId: "source-1",
    contentType: "article",
    targetWords: 10,
    overlapWords: 2
  });

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => countWords(chunk.text) <= 10));
});

test("chunker includes metadata", () => {
  const chunks = chunkSourceDocumentText("One paragraph with words.", {
    sourceId: "source-1",
    contentType: "blog",
    targetWords: 10,
    overlapWords: 0
  });

  assert.equal(chunks[0]?.metadataJson.source_id, "source-1");
  assert.equal(chunks[0]?.metadataJson.content_type, "blog");
  assert.equal(chunks[0]?.metadataJson.chunking_strategy, "paragraph-aware-v1");
});
