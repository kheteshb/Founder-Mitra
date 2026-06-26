import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  detectPersonaCategory,
  importPersonaMarkdownFiles,
  preparePersonaMarkdownFile,
  slugFromFilename,
  titleForPersonaFile
} from "../src/modules/persona";

test("persona markdown import derives stable slug, category, title, and full main text", async () => {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "persona md "));
  const filePath = join(folderPath, "sama_foundational.md");
  const body = "# Foundational\n\nFull markdown body for the persona file.\n";
  await fs.writeFile(filePath, body, "utf8");

  const prepared = await preparePersonaMarkdownFile(filePath, {
    importedAt: new Date("2026-05-13T00:00:00Z")
  });

  assert.ok(!("errors" in prepared));
  assert.equal(prepared.slug, "sama_foundational");
  assert.equal(prepared.category, "foundational");
  assert.equal(prepared.isFoundational, true);
  assert.equal(prepared.mainText, body);
  assert.notEqual(prepared.mainText, filePath);
  assert.equal(
    prepared.title,
    "Sam Altman Persona - Foundational Thinking, Default Character, and Core Mentor Behavior"
  );
});

test("persona markdown import detects requested categories", () => {
  assert.equal(detectPersonaCategory("sama_worldview"), "worldview");
  assert.equal(detectPersonaCategory("sama_on_startups"), "startup_judgment");
  assert.equal(detectPersonaCategory("sama_on_founders"), "founder_advice");
  assert.equal(detectPersonaCategory("sama_on_ambition_and_scale"), "ambition");
  assert.equal(detectPersonaCategory("sama_on_team_and_talent"), "team_talent");
  assert.equal(detectPersonaCategory("sama_on_product_and_users"), "product");
  assert.equal(detectPersonaCategory("sama_on_fundraising_and_investors"), "fundraising");
  assert.equal(detectPersonaCategory("sama_communication_style"), "communication_style");
  assert.equal(detectPersonaCategory("sama_contradictions_and_tensions"), "contradictions");
  assert.equal(detectPersonaCategory("sama_situation_response_patterns"), "situation_responses");
  assert.equal(detectPersonaCategory("sam_altman_persona_files_combined"), "comprehensive_master");
  assert.equal(detectPersonaCategory("synthesis_notes"), "extra_notes");
});

test("persona markdown import dry-run writes nothing and reports would-import titles", async () => {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "persona md "));
  await fs.writeFile(join(folderPath, "sama_worldview.md"), "# Worldview\n\n".repeat(20), "utf8");
  await fs.writeFile(join(folderPath, "empty.md"), "", "utf8");

  const report = await importPersonaMarkdownFiles({
    folderPath,
    personaId: "sama",
    dryRun: true,
    importedAt: new Date("2026-05-13T00:00:00Z")
  });

  assert.equal(report.mdFilesFound, 2);
  assert.equal(report.validFiles, 1);
  assert.equal(report.inserted, 1);
  assert.equal(report.invalidEmptyFiles.length, 1);
  assert.equal(report.importedTitles[0]?.category, "worldview");
});

test("persona markdown import creates readable unknown titles", () => {
  const slug = slugFromFilename("edge-case_notes.md");
  assert.equal(slug, "edge_case_notes");
  assert.equal(titleForPersonaFile(slug, "other"), "Sam Altman Persona - Edge Case Notes");
});
