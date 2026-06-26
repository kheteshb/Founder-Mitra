import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

import { parseJsonSourceImport, parseSourceImportFile } from "../src/modules/sources";

const fixturesDir = join(process.cwd(), "tests", "fixtures");

test("parses JSON object with sources array", async () => {
  const parsed = await parseSourceImportFile(join(fixturesDir, "sources-valid.json"));

  assert.equal(parsed.inputType, "json");
  assert.equal(parsed.rows.length, 2);
  assert.equal((parsed.rows[0]?.raw as { title?: string }).title, "Sample Sam Altman Interview");
});

test("parses JSON array", () => {
  const rows = parseJsonSourceImport('[{"title":"Array Source","url":"https://example.com/array"}]');

  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.rowNumber, 1);
});

test("parses CSV file", async () => {
  const parsed = await parseSourceImportFile(join(fixturesDir, "sources-valid.csv"));

  assert.equal(parsed.inputType, "csv");
  assert.equal(parsed.rows.length, 2);
  assert.equal((parsed.rows[0]?.raw as { title?: string }).title, "Sample Blog Essay");
});
