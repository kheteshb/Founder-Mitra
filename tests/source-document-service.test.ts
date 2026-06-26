import test from "node:test";
import assert from "node:assert/strict";

import type { DocumentChunk } from "../src/db/repositories/documentChunks";
import type { SourceDocument } from "../src/db/repositories/sourceDocuments";
import type { Source } from "../src/db/repositories/sources";
import type { Queryable } from "../src/db/repositories/types";
import type { ModelProvider } from "../src/modules/models";
import type { SourceDocumentRepository } from "../src/modules/sources";
import { SourceDocumentService } from "../src/modules/sources";

const fakeDb = {} as Queryable;

class InMemoryDocumentRepository implements SourceDocumentRepository {
  public source: Source | null = makeSource("source-1");

  public documents: SourceDocument[] = [];

  public chunks: DocumentChunk[] = [];

  public createdDocumentCount = 0;

  public createdChunkCount = 0;

  public updatedEmbeddingCount = 0;

  public async getSourceById(_db: Queryable, id: string): Promise<Source | null> {
    return this.source?.id === id ? this.source : null;
  }

  public async createSourceDocument(
    _db: Queryable,
    input: Parameters<SourceDocumentRepository["createSourceDocument"]>[1]
  ): Promise<SourceDocument> {
    this.createdDocumentCount += 1;
    const document = makeSourceDocument(input.sourceId, `document-${this.createdDocumentCount}`, input.cleanedText ?? "");
    this.documents.push(document);
    return document;
  }

  public async getSourceDocumentById(_db: Queryable, id: string): Promise<SourceDocument | null> {
    return this.documents.find((document) => document.id === id) ?? null;
  }

  public async listSourceDocumentsBySourceId(_db: Queryable, sourceId: string): Promise<SourceDocument[]> {
    return this.documents.filter((document) => document.sourceId === sourceId);
  }

  public async bulkCreateDocumentChunks(
    _db: Queryable,
    inputs: Parameters<SourceDocumentRepository["bulkCreateDocumentChunks"]>[1]
  ): Promise<DocumentChunk[]> {
    const chunks = inputs.map((input) => {
      this.createdChunkCount += 1;
      const chunk = makeDocumentChunk(input.sourceDocumentId, `chunk-${this.createdChunkCount}`, input.chunkIndex, input.text);
      this.chunks.push(chunk);
      return chunk;
    });
    return chunks;
  }

  public async listChunksByDocumentId(_db: Queryable, sourceDocumentId: string): Promise<DocumentChunk[]> {
    return this.chunks.filter((chunk) => chunk.sourceDocumentId === sourceDocumentId);
  }

  public async updateChunkEmbedding(
    _db: Queryable,
    id: string,
    embeddingModel: string,
    embeddingJson: Record<string, unknown>
  ): Promise<DocumentChunk | null> {
    this.updatedEmbeddingCount += 1;
    const chunk = this.chunks.find((candidate) => candidate.id === id);

    if (!chunk) {
      return null;
    }

    chunk.embeddingModel = embeddingModel;
    chunk.embeddingJson = embeddingJson;
    return chunk;
  }
}

test("source document service rejects missing source_id", async () => {
  const service = new SourceDocumentService({
    readTextFile: async () => "text"
  });

  await assert.rejects(
    () =>
      service.addSourceDocument({
        sourceId: "",
        filePath: "sample.txt",
        contentType: "transcript",
        dryRun: true
      }),
    /sourceId is required/
  );
});

test("source document service creates source document and chunks", async () => {
  const repository = new InMemoryDocumentRepository();
  const service = new SourceDocumentService({
    db: fakeDb,
    repository,
    readTextFile: async () => "First paragraph has useful words.\n\nSecond paragraph has more useful words."
  });

  const result = await service.addSourceDocument({
    sourceId: "source-1",
    filePath: "sample.txt",
    contentType: "essay",
    targetWords: 6,
    overlapWords: 0
  });

  assert.equal(result.document?.id, "document-1");
  assert.equal(repository.createdDocumentCount, 1);
  assert.equal(repository.createdChunkCount, 2);
  assert.equal(result.report.chunkCount, 2);
});

test("source document service dry-run does not write", async () => {
  const repository = new InMemoryDocumentRepository();
  const service = new SourceDocumentService({
    repository,
    readTextFile: async () => "Only one short paragraph."
  });

  const result = await service.addSourceDocument({
    sourceId: "source-1",
    filePath: "sample.txt",
    contentType: "notes",
    dryRun: true
  });

  assert.equal(result.document, null);
  assert.equal(repository.createdDocumentCount, 0);
  assert.equal(result.report.chunkCount, 1);
});

test("source document service embedding path works with mocked provider", async () => {
  const repository = new InMemoryDocumentRepository();
  const modelProvider = makeModelProvider(async () => ({
    embedding: [0.1, 0.2],
    model: "mock-embedding"
  }));
  const service = new SourceDocumentService({
    db: fakeDb,
    repository,
    modelProvider,
    readTextFile: async () => "First paragraph.\n\nSecond paragraph."
  });

  const result = await service.addSourceDocument({
    sourceId: "source-1",
    filePath: "sample.txt",
    contentType: "transcript",
    targetWords: 2,
    overlapWords: 0,
    embed: true
  });

  assert.equal(result.report.embedded, true);
  assert.equal(result.report.embeddingFailures.length, 0);
  assert.equal(repository.updatedEmbeddingCount, repository.createdChunkCount);
  assert.deepEqual(repository.chunks[0]?.embeddingJson, { values: [0.1, 0.2] });
});

test("source document service reports embedding failures", async () => {
  const repository = new InMemoryDocumentRepository();
  let calls = 0;
  const modelProvider = makeModelProvider(async () => {
    calls += 1;

    if (calls === 2) {
      throw new Error("embedding failed");
    }

    return {
      embedding: [0.1],
      model: "mock-embedding"
    };
  });
  const service = new SourceDocumentService({
    db: fakeDb,
    repository,
    modelProvider,
    readTextFile: async () => "First paragraph.\n\nSecond paragraph."
  });

  const result = await service.addSourceDocument({
    sourceId: "source-1",
    filePath: "sample.txt",
    contentType: "transcript",
    targetWords: 2,
    overlapWords: 0,
    embed: true
  });

  assert.equal(result.report.embeddingFailures.length, 1);
  assert.match(result.report.embeddingFailures[0]?.reason ?? "", /embedding failed/);
});

function makeModelProvider(embedText: ModelProvider["embedText"]): ModelProvider {
  return {
    name: "mock",
    generateText: async () => ({ text: "unused" }),
    generateStructured: async <T>() => ({ data: {} as T, rawText: "{}" }),
    embedText
  };
}

function makeSource(id: string): Source {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id,
    personaId: "sama",
    title: "Sample Source",
    url: "https://example.com/source",
    sourceName: null,
    authorOrHost: null,
    publishedAt: null,
    sourceType: null,
    primaryOrSecondary: null,
    transcriptAvailable: false,
    transcriptUrl: null,
    videoAudioUrl: null,
    approximateLength: null,
    topicTags: [],
    relevanceScore: null,
    includeInCorpus: "maybe",
    inclusionReason: null,
    mainText: null,
    rawMetadataJson: {},
    createdAt: now,
    updatedAt: now
  };
}

function makeSourceDocument(sourceId: string, id: string, cleanedText: string): SourceDocument {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id,
    sourceId,
    contentType: "essay",
    rawText: cleanedText,
    cleanedText,
    status: "chunked",
    metadataJson: {},
    createdAt: now,
    updatedAt: now
  };
}

function makeDocumentChunk(sourceDocumentId: string, id: string, chunkIndex: number, text: string): DocumentChunk {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id,
    sourceDocumentId,
    chunkIndex,
    text,
    tokenCountEstimate: 1,
    embeddingModel: null,
    embeddingJson: null,
    metadataJson: {},
    createdAt: now
  };
}
