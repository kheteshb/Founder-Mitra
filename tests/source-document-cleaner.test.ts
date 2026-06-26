import test from "node:test";
import assert from "node:assert/strict";

import { cleanSourceDocumentText } from "../src/modules/sources";

test("cleaner normalizes whitespace while preserving paragraph boundaries", () => {
  const cleaned = cleanSourceDocumentText("First   paragraph.\r\n\r\n\r\nSecond\t\tparagraph.");

  assert.equal(cleaned, "First paragraph.\n\nSecond paragraph.");
});

test("cleaner removes timestamp-only lines and isolated transcript artifacts", () => {
  const cleaned = cleanSourceDocumentText("00:12\n\n[Music]\n\nSam: Keep going.\n\n[Applause]\n\n01:23:45");

  assert.equal(cleaned, "Sam: Keep going.");
});

test("cleaner keeps speaker names", () => {
  const cleaned = cleanSourceDocumentText("Sam Altman:  Make something people want.");

  assert.equal(cleaned, "Sam Altman: Make something people want.");
});
