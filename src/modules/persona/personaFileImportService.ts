import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, extname, join, resolve } from "node:path";

import type { Queryable } from "../../db/repositories/types";
import type {
  InvalidPersonaMarkdownFile,
  PersonaMarkdownCategory,
  PersonaMarkdownImportOptions,
  PersonaMarkdownImportReport,
  PreparedPersonaMarkdownFile
} from "./personaFileImportTypes";

const TITLE_BY_CATEGORY: Record<Exclude<PersonaMarkdownCategory, "other">, string> = {
  foundational: "Sam Altman Persona - Foundational Thinking, Default Character, and Core Mentor Behavior",
  worldview: "Sam Altman Persona - Worldview, Technology Beliefs, AI, Progress, and Future",
  startup_judgment: "Sam Altman Persona - Startup Judgment, Markets, Timing, Product, Competition, and Strategy",
  founder_advice: "Sam Altman Persona - Founder Advice, Founder Traits, Focus, Persistence, and Execution",
  ambition: "Sam Altman Persona - Ambition, Scale, Power-Law Outcomes, and Thinking Bigger",
  team_talent: "Sam Altman Persona - Team Building, Talent, Cofounders, Hiring, and Leadership",
  product: "Sam Altman Persona - Product, Users, Early Product, User Love, and Iteration",
  fundraising: "Sam Altman Persona - Fundraising, Investors, Pitching, Timing, and Investor Psychology",
  communication_style: "Sam Altman Persona - Communication Style, Tone, Directness, Brevity, and Challenge Pattern",
  contradictions: "Sam Altman Persona - Contradictions, Tensions, Tradeoffs, and Nuanced Judgment",
  situation_responses: "Sam Altman Persona - Situation Responses for Founder Confusion, Fear, Avoidance, Drift, and Overbuilding",
  comprehensive_master: "Sam Altman Persona - Comprehensive Combined Master Persona File",
  extra_notes: "Sam Altman Persona - Extra Notes, Edge Cases, Observations, and Supporting Insights"
};

const FOUNDATIONAL_CATEGORIES = new Set<PersonaMarkdownCategory>([
  "foundational",
  "worldview",
  "startup_judgment",
  "founder_advice",
  "communication_style",
  "comprehensive_master"
]);

interface ExistingPersonaFileRow {
  id: string;
  slug: string;
  title: string;
  main_text: string | null;
  raw_metadata_json: Record<string, unknown> | null;
}

export async function importPersonaMarkdownFiles(
  options: PersonaMarkdownImportOptions
): Promise<PersonaMarkdownImportReport> {
  const folderPath = resolve(options.folderPath);
  const personaId = options.personaId?.trim() || "sama";
  const importedAt = options.importedAt ?? new Date();
  const mdFiles = await findMarkdownFiles(folderPath);
  const validFiles: PreparedPersonaMarkdownFile[] = [];
  const invalidEmptyFiles: InvalidPersonaMarkdownFile[] = [];

  for (const filePath of mdFiles) {
    const prepared = await preparePersonaMarkdownFile(filePath, {
      importedAt
    });

    if ("errors" in prepared) {
      invalidEmptyFiles.push(prepared);
    } else {
      validFiles.push(prepared);
    }
  }

  const report: PersonaMarkdownImportReport = {
    folderPath,
    personaId,
    dryRun: Boolean(options.dryRun),
    updateExisting: Boolean(options.updateExisting),
    mdFilesFound: mdFiles.length,
    validFiles: validFiles.length,
    inserted: 0,
    updated: 0,
    skippedDuplicates: [],
    invalidEmptyFiles,
    errors: [],
    totalCharactersImported: 0,
    finalPersonaFileCount: null,
    importedTitles: []
  };

  if (!options.db && !options.dryRun) {
    throw new Error("Database connection is required unless --dry-run is used.");
  }

  const seenSlugs = new Set<string>();
  const seenHashes = new Set<string>();

  for (const file of validFiles) {
    if (seenSlugs.has(file.slug)) {
      report.skippedDuplicates.push({
        filePath: file.filePath,
        slug: file.slug,
        title: file.title,
        reason: "duplicate_slug"
      });
      continue;
    }

    if (seenHashes.has(file.contentHash)) {
      report.skippedDuplicates.push({
        filePath: file.filePath,
        slug: file.slug,
        title: file.title,
        reason: "duplicate_content_hash"
      });
      continue;
    }

    seenSlugs.add(file.slug);
    seenHashes.add(file.contentHash);

    try {
      const existingBySlug = options.db ? await getPersonaFileBySlug(options.db, file.slug) : null;
      const existingByHash = options.db ? await getPersonaFileByContentHash(options.db, file.contentHash, personaId) : null;
      const existing = existingBySlug ?? existingByHash;

      if (existing) {
        if (existingBySlug && options.updateExisting) {
          if (!options.dryRun && options.db) {
            await updatePersonaFileFromMarkdown(options.db, existingBySlug.id, file, personaId);
          }
          report.updated += 1;
          report.totalCharactersImported += file.characterCount;
          report.importedTitles.push(toImportedTitle(file));
        } else {
          report.skippedDuplicates.push({
            filePath: file.filePath,
            slug: file.slug,
            title: file.title,
            existingPersonaFileId: existing.id,
            reason: existingBySlug ? "duplicate_slug" : "duplicate_content_hash"
          });
        }
        continue;
      }

      if (!options.dryRun && options.db) {
        await insertPersonaFileFromMarkdown(options.db, file, personaId);
      }
      report.inserted += 1;
      report.totalCharactersImported += file.characterCount;
      report.importedTitles.push(toImportedTitle(file));
    } catch (error) {
      report.errors.push(`${file.filePath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (options.db) {
    report.finalPersonaFileCount = await countPersonaFilesForPersona(options.db, personaId);
  }

  return report;
}

export async function findMarkdownFiles(folderPath: string): Promise<string[]> {
  const entries = await fs.readdir(folderPath, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(folderPath, entry.name);

    if (entry.isDirectory()) {
      files.push(...await findMarkdownFiles(fullPath));
      continue;
    }

    if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
      files.push(fullPath);
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

export async function preparePersonaMarkdownFile(
  filePath: string,
  options: { importedAt: Date }
): Promise<PreparedPersonaMarkdownFile | InvalidPersonaMarkdownFile> {
  const fileName = basename(filePath);

  try {
    const [stat, content] = await Promise.all([
      fs.stat(filePath),
      fs.readFile(filePath, "utf8")
    ]);

    if (!content.trim()) {
      return {
        filePath,
        fileName,
        errors: ["markdown file is empty"]
      };
    }

    const slug = slugFromFilename(fileName);
    const category = detectPersonaCategory(slug);
    const contentHash = hashText(content);
    const rawMetadataJson = {
      original_file_path: filePath,
      file_name: fileName,
      file_size_bytes: stat.size,
      content_hash: contentHash,
      imported_from: "local_persona_md",
      imported_at: options.importedAt.toISOString(),
      detected_category: category
    };

    return {
      filePath,
      fileName,
      fileSizeBytes: stat.size,
      slug,
      title: titleForPersonaFile(slug, category),
      category,
      isFoundational: FOUNDATIONAL_CATEGORIES.has(category),
      mainText: content,
      contentHash,
      characterCount: content.length,
      rawMetadataJson
    };
  } catch (error) {
    return {
      filePath,
      fileName,
      errors: [error instanceof Error ? error.message : String(error)]
    };
  }
}

export function detectPersonaCategory(slug: string): PersonaMarkdownCategory {
  if (slug.includes("combined") || slug.includes("comprehensive") || slug.includes("master")) {
    return "comprehensive_master";
  }

  if (slug.includes("synthesis") || slug.includes("extra") || slug.includes("notes") || slug.includes("edge")) {
    return "extra_notes";
  }

  if (slug.includes("foundational") || slug.includes("core_character") || slug.includes("operating_principles")) {
    return "foundational";
  }

  if (slug.includes("worldview") || slug.includes("ai_and_future") || slug.includes("future")) {
    return "worldview";
  }

  if (slug.includes("startup_judgment") || slug.includes("on_startups") || slug.includes("strategy_and_focus")) {
    return "startup_judgment";
  }

  if (slug.includes("founder_advice") || slug.includes("on_founders")) {
    return "founder_advice";
  }

  if (slug.includes("ambition") || slug.includes("scale")) {
    return "ambition";
  }

  if (slug.includes("team") || slug.includes("talent") || slug.includes("leadership")) {
    return "team_talent";
  }

  if (slug.includes("product") || slug.includes("users")) {
    return "product";
  }

  if (slug.includes("fundraising") || slug.includes("investors")) {
    return "fundraising";
  }

  if (slug.includes("communication_style")) {
    return "communication_style";
  }

  if (slug.includes("contradictions") || slug.includes("tensions")) {
    return "contradictions";
  }

  if (slug.includes("situation") || slug.includes("response")) {
    return "situation_responses";
  }

  return "other";
}

export function titleForPersonaFile(slug: string, category: PersonaMarkdownCategory): string {
  if (category !== "other") {
    return TITLE_BY_CATEGORY[category];
  }

  return `Sam Altman Persona - ${readableTitleFromSlug(slug)}`;
}

export function slugFromFilename(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/u, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "_")
    .replace(/^_+|_+$/gu, "");
}

export function formatPersonaMarkdownImportReport(report: PersonaMarkdownImportReport): string {
  const lines = [
    "Persona markdown import report",
    `Folder: ${report.folderPath}`,
    `Persona ID: ${report.personaId}`,
    `Dry run: ${report.dryRun ? "yes" : "no"}`,
    `Update existing: ${report.updateExisting ? "yes" : "no"}`,
    `MD files found: ${report.mdFilesFound}`,
    `Valid files: ${report.validFiles}`,
    `Inserted: ${report.inserted}`,
    `Updated: ${report.updated}`,
    `Skipped duplicates: ${report.skippedDuplicates.length}`,
    `Invalid empty files: ${report.invalidEmptyFiles.length}`,
    `Errors: ${report.errors.length}`,
    `Total characters imported: ${report.totalCharactersImported}`,
    `Final persona_files count for persona_id=${report.personaId}: ${report.finalPersonaFileCount ?? "unknown"}`
  ];

  if (report.importedTitles.length > 0) {
    lines.push("", report.dryRun ? "Would import:" : "Imported/updated:");
    for (const item of report.importedTitles) {
      lines.push(`- ${item.title} | category=${item.category} | foundational=${item.isFoundational ? "yes" : "no"} | slug=${item.slug}`);
    }
  }

  if (report.skippedDuplicates.length > 0) {
    lines.push("", "Skipped duplicates:");
    for (const duplicate of report.skippedDuplicates) {
      const existing = duplicate.existingPersonaFileId ? ` existing=${duplicate.existingPersonaFileId}` : "";
      lines.push(`- ${duplicate.title} | slug=${duplicate.slug} | ${duplicate.reason}${existing}`);
    }
  }

  if (report.invalidEmptyFiles.length > 0) {
    lines.push("", "Invalid empty files:");
    for (const invalid of report.invalidEmptyFiles) {
      lines.push(`- ${invalid.filePath} - ${invalid.errors.join("; ")}`);
    }
  }

  if (report.errors.length > 0) {
    lines.push("", "Errors:");
    for (const error of report.errors) {
      lines.push(`- ${error}`);
    }
  }

  return lines.join("\n");
}

function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

async function insertPersonaFileFromMarkdown(
  db: Queryable,
  file: PreparedPersonaMarkdownFile,
  personaId: string
): Promise<void> {
  await db.query(
    `
      insert into persona_files (
        id,
        persona_id,
        title,
        slug,
        category,
        main_text,
        content_markdown,
        is_foundational,
        source_type,
        raw_metadata_json,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $6, $7, 'generated_persona_md', $8, $8)
    `,
    [
      randomUUID(),
      personaId,
      file.title,
      file.slug,
      file.category,
      file.mainText,
      file.isFoundational,
      file.rawMetadataJson
    ]
  );
}

async function updatePersonaFileFromMarkdown(
  db: Queryable,
  id: string,
  file: PreparedPersonaMarkdownFile,
  personaId: string
): Promise<void> {
  await db.query(
    `
      update persona_files
      set
        persona_id = $2,
        title = $3,
        category = $4,
        main_text = $5,
        content_markdown = $5,
        is_foundational = $6,
        source_type = 'generated_persona_md',
        raw_metadata_json = $7,
        metadata_json = $7,
        updated_at = now()
      where id = $1
    `,
    [
      id,
      personaId,
      file.title,
      file.category,
      file.mainText,
      file.isFoundational,
      file.rawMetadataJson
    ]
  );
}

async function getPersonaFileBySlug(db: Queryable, slug: string): Promise<ExistingPersonaFileRow | null> {
  const result = await db.query<ExistingPersonaFileRow>(
    `
      select id, slug, title, main_text, raw_metadata_json
      from persona_files
      where slug = $1
      limit 1
    `,
    [slug]
  );
  return result.rows[0] ?? null;
}

async function getPersonaFileByContentHash(
  db: Queryable,
  contentHash: string,
  personaId: string
): Promise<ExistingPersonaFileRow | null> {
  const result = await db.query<ExistingPersonaFileRow>(
    `
      select id, slug, title, main_text, raw_metadata_json
      from persona_files
      where persona_id = $1
        and raw_metadata_json ->> 'content_hash' = $2
      limit 1
    `,
    [personaId, contentHash]
  );
  return result.rows[0] ?? null;
}

async function countPersonaFilesForPersona(db: Queryable, personaId: string): Promise<number> {
  const result = await db.query<{ count: string }>(
    `select count(*)::text as count from persona_files where persona_id = $1`,
    [personaId]
  );
  return Number(result.rows[0]?.count ?? 0);
}

function toImportedTitle(file: PreparedPersonaMarkdownFile): PersonaMarkdownImportReport["importedTitles"][number] {
  return {
    title: file.title,
    category: file.category,
    isFoundational: file.isFoundational,
    slug: file.slug
  };
}

function readableTitleFromSlug(slug: string): string {
  return slug
    .split("_")
    .filter(Boolean)
    .map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`)
    .join(" ");
}
