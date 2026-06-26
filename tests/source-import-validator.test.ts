import test from "node:test";
import assert from "node:assert/strict";

import { validateSourceImportRow } from "../src/modules/sources";

test("validator rejects missing title", () => {
  const result = validateSourceImportRow({
    rowNumber: 1,
    raw: { title: "", url: "https://example.com/source" }
  });

  assert.ok(!("sourceInput" in result));
  assert.deepEqual(result.errors, ["title is required"]);
});

test("validator rejects invalid URL", () => {
  const result = validateSourceImportRow({
    rowNumber: 1,
    raw: { title: "Bad URL", url: "not a url" }
  });

  assert.ok(!("sourceInput" in result));
  assert.match(result.errors.join(" "), /valid http or https URL/);
});

test("validator normalizes booleans and topic tags", () => {
  const result = validateSourceImportRow({
    rowNumber: 1,
    raw: {
      title: "Valid Source",
      url: "https://example.com/source/",
      transcript_available: "yes",
      topic_tags: "startups, leadership; ambition"
    }
  });

  assert.ok("sourceInput" in result);
  assert.equal(result.sourceInput.transcriptAvailable, true);
  assert.deepEqual(result.sourceInput.topicTags, ["startups", "leadership", "ambition"]);
  assert.equal(result.sourceInput.url, "https://example.com/source");
});

test("validator validates relevance score", () => {
  const result = validateSourceImportRow({
    rowNumber: 1,
    raw: {
      title: "Invalid Score",
      url: "https://example.com/source",
      relevance_score: "12"
    }
  });

  assert.ok(!("sourceInput" in result));
  assert.match(result.errors.join(" "), /relevance_score/);
});

test("validator validates include_in_corpus", () => {
  const result = validateSourceImportRow({
    rowNumber: 1,
    raw: {
      title: "Invalid Include",
      url: "https://example.com/source",
      include_in_corpus: "later"
    }
  });

  assert.ok(!("sourceInput" in result));
  assert.match(result.errors.join(" "), /include_in_corpus/);
});
