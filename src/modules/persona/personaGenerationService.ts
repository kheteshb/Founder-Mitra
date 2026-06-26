import {
  createPersonaFile,
  getPersonaFileBySlug,
  upsertPersonaFile
} from "../../db/repositories/personaFiles";
import type { PersonaFile } from "../../db/repositories/personaFiles";
import type { Queryable } from "../../db/repositories/types";
import { createModelProvider, EmptyModelResponseError, ModelProviderError } from "../models";
import type { ModelProvider } from "../models";
import { getPersonaCategoryConfig } from "./personaCategories";
import { buildPersonaGenerationPrompt } from "./personaPromptBuilder";
import { PersonaSourceSelector } from "./personaSourceSelector";
import type {
  GeneratePersonaFileOptions,
  PersonaCategorySlug,
  PersonaFileRepository,
  PersonaGenerationReport,
  PersonaSourceSummary,
  SelectedPersonaChunk
} from "./personaGenerationTypes";

const MIN_MARKDOWN_LENGTH = 700;

export interface PersonaGenerationServiceOptions {
  db?: Queryable;
  modelProvider?: ModelProvider;
  sourceSelector?: Pick<PersonaSourceSelector, "selectChunks">;
  personaFileRepository?: PersonaFileRepository;
}

const defaultPersonaFileRepository: PersonaFileRepository = {
  getPersonaFileBySlug,
  createPersonaFile,
  upsertPersonaFile
};

export class PersonaGenerationService {
  private readonly db?: Queryable;

  private readonly modelProvider: ModelProvider;

  private readonly sourceSelector?: Pick<PersonaSourceSelector, "selectChunks">;

  private readonly personaFileRepository: PersonaFileRepository;

  public constructor(options: PersonaGenerationServiceOptions = {}) {
    this.db = options.db;
    this.modelProvider = options.modelProvider ?? createModelProvider();
    this.sourceSelector = options.sourceSelector;
    this.personaFileRepository = options.personaFileRepository ?? defaultPersonaFileRepository;
  }

  public async generatePersonaFile(
    category: string,
    options: GeneratePersonaFileOptions = {}
  ): Promise<PersonaGenerationReport> {
    const config = getPersonaCategoryConfig(category);

    if (!config) {
      throw new Error(`Unknown persona category "${category}".`);
    }

    const selector = this.sourceSelector ?? new PersonaSourceSelector(this.requireDb());
    const selectedChunks = await selector.selectChunks(config, options.maxChunks ?? config.maxChunks);
    const selectedSources = summarizeSources(selectedChunks);
    const report: PersonaGenerationReport = {
      category: config.slug,
      title: config.title,
      selectedChunkCount: selectedChunks.length,
      selectedSourceCount: selectedSources.length,
      selectedSources,
      dryRun: Boolean(options.dryRun),
      warnings: []
    };

    if (selectedChunks.length === 0) {
      report.warnings.push("No source chunks found for this persona category.");
      return report;
    }

    const prompt = buildPersonaGenerationPrompt(config, selectedChunks);
    const modelOutput = await this.modelProvider.generateText({
      systemInstruction:
        "You generate source-grounded Sama Mentor persona markdown files. Use only supplied evidence and preserve uncertainty.",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.2,
      maxOutputTokens: 5000
    });
    const markdown = modelOutput.text.trim();
    report.markdown = markdown;
    report.modelUsed = getModelName(modelOutput.raw);

    validatePersonaMarkdown(markdown);

    if (options.dryRun) {
      return report;
    }

    const db = this.requireDb();
    const sourceIds = selectedSources.map((source) => source.sourceId);
    const input = {
      slug: config.slug,
      title: config.title,
      category: config.slug,
      contentMarkdown: markdown,
      isFoundational: config.isFoundational,
      confidenceScore: null,
      sourceIds,
      metadataJson: {
        generated_by: "persona_generation_service",
        selected_chunk_count: selectedChunks.length,
        selected_source_count: selectedSources.length,
        prompt_focus: config.promptFocus
      }
    };

    const saved = await this.savePersonaFile(db, config.slug, input, Boolean(options.overwrite));
    report.savedPersonaFileId = saved.id;

    return report;
  }

  private async savePersonaFile(
    db: Queryable,
    slug: PersonaCategorySlug,
    input: Parameters<PersonaFileRepository["createPersonaFile"]>[1],
    overwrite: boolean
  ): Promise<PersonaFile> {
    const existing = await this.personaFileRepository.getPersonaFileBySlug(db, slug);

    if (existing && !overwrite) {
      throw new Error(`Persona file "${slug}" already exists. Use --overwrite to replace it.`);
    }

    if (overwrite) {
      return this.personaFileRepository.upsertPersonaFile(db, input);
    }

    return this.personaFileRepository.createPersonaFile(db, input);
  }

  private requireDb(): Queryable {
    if (!this.db) {
      throw new Error("Database connection is required for persona generation.");
    }

    return this.db;
  }
}

export function validatePersonaMarkdown(markdown: string): void {
  const trimmed = markdown.trim();

  if (!trimmed) {
    throw new EmptyModelResponseError("Persona generation returned empty markdown.");
  }

  if (!trimmed.startsWith("# ")) {
    throw new ModelProviderError("Persona markdown must start with a level-one heading.");
  }

  if (trimmed.length < MIN_MARKDOWN_LENGTH) {
    throw new ModelProviderError("Persona markdown is too short to be useful.");
  }

  if (!/## Source Evidence/i.test(trimmed)) {
    throw new ModelProviderError("Persona markdown must include a Source Evidence section.");
  }

  if (!/## Confidence Notes/i.test(trimmed)) {
    throw new ModelProviderError("Persona markdown must include a Confidence Notes section.");
  }
}

export function formatPersonaGenerationReport(report: PersonaGenerationReport): string {
  const lines = [
    "Persona generation report",
    `Category: ${report.category}`,
    `Title: ${report.title}`,
    `Selected chunks: ${report.selectedChunkCount}`,
    `Selected sources: ${report.selectedSourceCount}`,
    `Dry run: ${report.dryRun ? "yes" : "no"}`,
    `Saved persona file ID: ${report.savedPersonaFileId ?? "not saved"}`,
    `Model: ${report.modelUsed ?? "unknown"}`,
    `Warnings: ${report.warnings.length}`
  ];

  if (report.selectedSources.length > 0) {
    lines.push("", "Selected sources:");

    for (const source of report.selectedSources) {
      lines.push(`- ${source.sourceId}: ${source.title} (${source.chunkCount} chunks) ${source.url}`);
    }
  }

  if (report.warnings.length > 0) {
    lines.push("", "Warnings:");

    for (const warning of report.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  return lines.join("\n");
}

function summarizeSources(chunks: SelectedPersonaChunk[]): PersonaSourceSummary[] {
  const bySource = new Map<string, PersonaSourceSummary>();

  for (const chunk of chunks) {
    const existing = bySource.get(chunk.sourceId);

    if (existing) {
      existing.chunkCount += 1;
      continue;
    }

    bySource.set(chunk.sourceId, {
      sourceId: chunk.sourceId,
      title: chunk.sourceTitle,
      url: chunk.sourceUrl,
      chunkCount: 1
    });
  }

  return Array.from(bySource.values());
}

function getModelName(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }

  const maybeModelVersion = "modelVersion" in raw ? (raw as { modelVersion?: unknown }).modelVersion : undefined;
  return typeof maybeModelVersion === "string" ? maybeModelVersion : undefined;
}
