import test from "node:test";
import assert from "node:assert/strict";

import type { PersonaFile } from "../src/db/repositories/personaFiles";
import type { Queryable } from "../src/db/repositories/types";
import type { ModelProvider } from "../src/modules/models";
import type { PersonaFileRepository, SelectedPersonaChunk } from "../src/modules/persona";
import { ModelProviderError } from "../src/modules/models";
import { PersonaGenerationService } from "../src/modules/persona";

const fakeDb = {} as Queryable;

test("generation service validates category", async () => {
  const service = makeService();

  await assert.rejects(() => service.generatePersonaFile("not_a_category"), /Unknown persona category/);
});

test("generation service handles no chunks found", async () => {
  let modelCalls = 0;
  const service = makeService({
    chunks: [],
    modelProvider: makeModelProvider(async () => {
      modelCalls += 1;
      return { text: makeValidMarkdown() };
    })
  });

  const report = await service.generatePersonaFile("sama_ambition", { dryRun: true });

  assert.equal(report.selectedChunkCount, 0);
  assert.equal(report.warnings.length, 1);
  assert.equal(modelCalls, 0);
});

test("generation service calls model provider and saves persona file", async () => {
  const repository = new InMemoryPersonaFileRepository();
  const service = makeService({ repository });

  const report = await service.generatePersonaFile("sama_ambition");

  assert.equal(report.savedPersonaFileId, "persona-1");
  assert.equal(repository.createCalls, 1);
  assert.equal(repository.saved[0]?.slug, "sama_ambition");
});

test("generation service dry-run does not save persona file", async () => {
  const repository = new InMemoryPersonaFileRepository();
  const service = makeService({ repository });

  const report = await service.generatePersonaFile("sama_ambition", { dryRun: true });

  assert.equal(report.savedPersonaFileId, undefined);
  assert.equal(repository.createCalls, 0);
  assert.match(report.markdown ?? "", /# Sama Ambition/);
});

test("generation service requires overwrite for existing persona file", async () => {
  const repository = new InMemoryPersonaFileRepository();
  repository.existing = makePersonaFile("existing");
  const service = makeService({ repository });

  await assert.rejects(() => service.generatePersonaFile("sama_ambition"), /already exists/);
});

test("generation service overwrites existing persona file when requested", async () => {
  const repository = new InMemoryPersonaFileRepository();
  repository.existing = makePersonaFile("existing");
  const service = makeService({ repository });

  const report = await service.generatePersonaFile("sama_ambition", { overwrite: true });

  assert.equal(report.savedPersonaFileId, "persona-upserted");
  assert.equal(repository.upsertCalls, 1);
});

test("generation service rejects empty or generic model output", async () => {
  const service = makeService({
    modelProvider: makeModelProvider(async () => ({ text: "" }))
  });

  await assert.rejects(
    () => service.generatePersonaFile("sama_ambition", { dryRun: true }),
    ModelProviderError
  );
});

class InMemoryPersonaFileRepository implements PersonaFileRepository {
  public existing: PersonaFile | null = null;

  public saved: PersonaFile[] = [];

  public createCalls = 0;

  public upsertCalls = 0;

  public async getPersonaFileBySlug(): Promise<PersonaFile | null> {
    return this.existing;
  }

  public async createPersonaFile(_db: Queryable, input: Parameters<PersonaFileRepository["createPersonaFile"]>[1]): Promise<PersonaFile> {
    this.createCalls += 1;
    const personaFile = makePersonaFile("persona-1", input.slug, input.contentMarkdown);
    this.saved.push(personaFile);
    return personaFile;
  }

  public async upsertPersonaFile(_db: Queryable, input: Parameters<PersonaFileRepository["upsertPersonaFile"]>[1]): Promise<PersonaFile> {
    this.upsertCalls += 1;
    return makePersonaFile("persona-upserted", input.slug, input.contentMarkdown);
  }
}

function makeService(options: {
  chunks?: SelectedPersonaChunk[];
  modelProvider?: ModelProvider;
  repository?: PersonaFileRepository;
} = {}): PersonaGenerationService {
  return new PersonaGenerationService({
    db: fakeDb,
    sourceSelector: {
      selectChunks: async () => options.chunks ?? [makeSelectedChunk()]
    },
    modelProvider: options.modelProvider ?? makeModelProvider(async () => ({ text: makeValidMarkdown() })),
    personaFileRepository: options.repository ?? new InMemoryPersonaFileRepository()
  });
}

function makeModelProvider(generateText: ModelProvider["generateText"]): ModelProvider {
  return {
    name: "mock",
    generateText,
    generateStructured: async <T>() => ({ data: {} as T, rawText: "{}" }),
    embedText: async () => ({ embedding: [0.1], model: "mock" })
  };
}

function makeSelectedChunk(): SelectedPersonaChunk {
  return {
    chunkId: "chunk-1",
    sourceDocumentId: "document-1",
    chunkIndex: 0,
    chunkText: "Founders should think bigger but still stay close to users.",
    tokenCountEstimate: 12,
    chunkMetadataJson: {},
    sourceId: "source-1",
    sourceTitle: "Ambition Source",
    sourceUrl: "https://example.com/ambition",
    sourceName: "Example",
    authorOrHost: "Sample",
    sourceType: "essay",
    primaryOrSecondary: "primary",
    topicTags: ["ambition"],
    relevanceScore: 9,
    includeInCorpus: "yes",
    documentContentType: "essay",
    selectionScore: 100,
    matchedTopicTags: ["ambition"]
  };
}

function makePersonaFile(id: string, slug = "sama_ambition", contentMarkdown = makeValidMarkdown()): PersonaFile {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id,
    personaId: "sama",
    slug,
    title: "Sama Ambition",
    category: slug,
    mainText: contentMarkdown,
    contentMarkdown,
    isFoundational: false,
    sourceType: "generated_persona_md",
    confidenceScore: null,
    sourceIds: ["source-1"],
    rawMetadataJson: {},
    metadataJson: {},
    createdAt: now,
    updatedAt: now
  };
}

function makeValidMarkdown(): string {
  return `# Sama Ambition

## Purpose
This file captures source-grounded patterns about ambition for the later mentor system.

## Core Claims
- claim: Sama pushes founders to think on a larger scale while staying grounded in evidence.
  confidence: high
  supporting_source_ids: source-1
  evidence_note: The provided source chunk explicitly connects bigger thinking with users.
- claim: Ambition should not become detached from product truth.
  confidence: medium
  supporting_source_ids: source-1
  evidence_note: The source supports a tension between scale and user closeness.

## Behavioral Patterns
The persona challenges small goals, asks what could compound, and pulls the founder back to concrete user evidence.

## Do Rules
- Push for larger ambition when the founder is optimizing for comfort.
- Ask for concrete evidence from users before accepting a grand plan.

## Don't Rules
- Do not invent unsupported claims.
- Do not praise ambition that has no operational path.

## Situation Triggers
Retrieve when the founder is thinking too small, avoiding a power-law bet, or confusing ambition with overbuilding.

## Contradictions / Tensions
Think bigger, but start with a narrow wedge. Hold conviction, but keep listening to users.

## Source Evidence
- source-1: Ambition Source (https://example.com/ambition)

## Confidence Notes
Well-supported: bigger thinking and user grounding. Weakly-supported: exact phrasing of future mentor responses.
`;
}
