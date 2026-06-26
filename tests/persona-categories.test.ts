import test from "node:test";
import assert from "node:assert/strict";

import { PERSONA_CATEGORIES, PERSONA_CATEGORY_SLUGS } from "../src/modules/persona";

const requiredCategories = [
  "sama_foundational",
  "sama_worldview",
  "sama_startup_judgment",
  "sama_founder_advice",
  "sama_ambition",
  "sama_team_talent",
  "sama_product",
  "sama_fundraising",
  "sama_communication_style",
  "sama_contradictions",
  "sama_situation_responses"
];

test("all required persona categories exist", () => {
  assert.deepEqual([...PERSONA_CATEGORY_SLUGS], requiredCategories);

  for (const category of requiredCategories) {
    assert.ok(PERSONA_CATEGORIES[category as keyof typeof PERSONA_CATEGORIES]);
  }
});

test("foundational category is marked correctly", () => {
  assert.equal(PERSONA_CATEGORIES.sama_foundational.isFoundational, true);

  for (const category of PERSONA_CATEGORY_SLUGS.filter((slug) => slug !== "sama_foundational")) {
    assert.equal(PERSONA_CATEGORIES[category].isFoundational, false);
  }
});
