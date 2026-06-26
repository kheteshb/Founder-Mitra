import test from "node:test";
import assert from "node:assert/strict";

import {
  getPersonaGenerationCliCategories,
  parsePersonaGenerationCliArgs,
  validatePersonaGenerationCliOptions,
  PERSONA_CATEGORY_SLUGS
} from "../src/modules/persona";

test("persona CLI requires category unless all is used", () => {
  const options = parsePersonaGenerationCliArgs(["--dry-run"]);
  const errors = validatePersonaGenerationCliOptions(options);

  assert.match(errors.join(" "), /--category is required/);
});

test("persona CLI parses dry-run category command", () => {
  const options = parsePersonaGenerationCliArgs(["--category=sama_ambition", "--dry-run", "--max-chunks=3"]);
  const errors = validatePersonaGenerationCliOptions(options);

  assert.deepEqual(errors, []);
  assert.equal(options.category, "sama_ambition");
  assert.equal(options.dryRun, true);
  assert.equal(options.maxChunks, 3);
});

test("persona CLI all processes all categories", () => {
  const options = parsePersonaGenerationCliArgs(["--all", "--dry-run"]);
  const errors = validatePersonaGenerationCliOptions(options);

  assert.deepEqual(errors, []);
  assert.deepEqual(getPersonaGenerationCliCategories(options), [...PERSONA_CATEGORY_SLUGS]);
});
