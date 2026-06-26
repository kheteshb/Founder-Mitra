import test from "node:test";
import assert from "node:assert/strict";

import { normalizeSourceUrl } from "../src/modules/sources";

test("normalizes source URLs by trimming and removing safe trailing slash", () => {
  assert.equal(normalizeSourceUrl(" https://example.com/path/ "), "https://example.com/path");
});

test("removes common tracking params", () => {
  assert.equal(
    normalizeSourceUrl("https://example.com/path?utm_source=deep&utm_medium=research&id=123"),
    "https://example.com/path?id=123"
  );
});

test("keeps meaningful query params", () => {
  assert.equal(
    normalizeSourceUrl("https://example.com/search?q=sam%20altman&page=2"),
    "https://example.com/search?q=sam+altman&page=2"
  );
});
