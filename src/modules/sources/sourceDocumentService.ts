import { readFile } from "node:fs/promises";

import {
  bulkCreateDocumentChunks,
  listChunksByDocumentId,
  updateChunkEmbedding
} from "../../db/repositories/documentChunks";
import {
  createSourceDocument,
  getSourceDocumentById,
  listSourceDocumentsBySourceId
} from "../../db/repositories/sourceDocuments";
import { getSourceById } from "../../db/repositories/sources";
import type { CreateDocumentChunkInput, DocumentChunk } from "../../db/repositories/documentChunks";
import type { SourceDocument } from "../../db/repositories/sourceDocuments";
import type { Queryable } from "../../db/repositories/types";
import { createModelProvider } from "../models";
import type { ModelProvider } from "../models";
import { chunkSourceDocumentText, getDefaultChunkingOptions } from "./sourceDocumentChunker";
import { cleanSourceDocumentText } from "./sourceDocumentCleaner";
import type {
  AddSourceDocumentInput,
  AddSourceDocumentResult,
  PreparedDocumentChunk,
  SourceDocumentRepository,
  SourceDocumentReport,
  SourceDocumentServiceOptions
} from "./sourceDocumentTypes";

const defaultRepository: SourceDocumentRepository = {
  getSourceById,
  createSourceDocument,
  getSourceDocumentById,
  listSourceDocumentsBySourceId,
  bulkCreateDocumentChunks,
  listChunksByDocumentId,
  updateChunkEmbedding
};

export class SourceDocumentService {
  private readonly db?: Queryable;

  private readonly repository: SourceDocumentRepository;

  private readonly modelProvider?: ModelProvider;

  private readonly readTextFile: (filePath: string) => Promise<string>;

  public constructor(options: SourceDocumentServiceOptions = {}) {
    this.db = options.db;
    this.repository = options.repository ?? defaultRepository;
    this.modelProvider = options.modelProvider;
    this.readTextFile = options.readTextFile ?? ((filePath) => readFile(filePath, "utf8"));
  }

  public async addSourceDocument(input: AddSourceDocumentInput): Promise<AddSourceDocumentResult> {
    validateAddSourceDocumentInput(input);

    const rawText = await this.readTextFile(input.filePath);
    const cleanedText = cleanSourceDocumentText(rawText);
    const { targetWords, overlapWords } = resolveChunkingOptions(input.targetWords, input.overlapWords);
    const preparedChunks = chunkSourceDocumentText(cleanedText, {
      sourceId: input.sourceId,
      contentType: input.contentType,
      targetWords,
      overlapWords
    });
    const report = createInitialReport(input, rawText, cleanedText, preparedChunks.length, targetWords, overlapWords);

    if (input.dryRun) {
      return {
        document: null,
        chunks: preparedChunks,
        report
      };
    }

    const db = this.requireDb();
    const source = await this.repository.getSourceById(db, input.sourceId);

    if (!source) {
      throw new Error(`Source ${input.sourceId} was not found.`);
    }

    const document = await this.repository.createSourceDocument(db, {
      sourceId: input.sourceId,
      contentType: input.contentType,
      rawText,
      cleanedText,
      status: "chunked",
      metadataJson: {
        file_path: input.filePath,
        raw_character_count: rawText.length,
        cleaned_character_count: cleanedText.length,
        chunk_count: preparedChunks.length,
        target_words: targetWords,
        overlap_words: overlapWords
      }
    });
    report.sourceDocumentId = document.id;

    const chunkInputs = preparedChunks.map((chunk): CreateDocumentChunkInput => ({
      sourceDocumentId: document.id,
      chunkIndex: chunk.chunkIndex,
      text: chunk.text,
      tokenCountEstimate: chunk.tokenCountEstimate,
      metadataJson: chunk.metadataJson
    }));
    let createdChunks = await this.repository.bulkCreateDocumentChunks(db, chunkInputs);

    if (input.embed) {
      createdChunks = await this.embedChunks(db, createdChunks, report);
    }

    return {
      document,
      chunks: createdChunks,
      report
    };
  }

  public async getSourceDocumentById(id: string): Promise<SourceDocument | null> {
    return this.repository.getSourceDocumentById(this.requireDb(), id);
  }

  public async listDocumentsForSource(sourceId: string): Promise<SourceDocument[]> {
    return this.repository.listSourceDocumentsBySourceId(this.requireDb(), sourceId);
  }

  public async createChunksForDocument(documentId: string): Promise<DocumentChunk[]> {
    const db = this.requireDb();
    const document = await this.repository.getSourceDocumentById(db, documentId);

    if (!document) {
      throw new Error(`Source document ${documentId} was not found.`);
    }

    const cleanedText = document.cleanedText ?? document.rawText ?? "";
    const chunks = chunkSourceDocumentText(cleanedText, {
      sourceId: document.sourceId,
      contentType: document.contentType as AddSourceDocumentInput["contentType"]
    });
    const inputs = chunks.map((chunk): CreateDocumentChunkInput => ({
      sourceDocumentId: document.id,
      chunkIndex: chunk.chunkIndex,
      text: chunk.text,
      tokenCountEstimate: chunk.tokenCountEstimate,
      metadataJson: chunk.metadataJson
    }));

    return this.repository.bulkCreateDocumentChunks(db, inputs);
  }

  public async getChunksForDocument(documentId: string): Promise<DocumentChunk[]> {
    return this.repository.listChunksByDocumentId(this.requireDb(), documentId);
  }

  private async embedChunks(
    db: Queryable,
    chunks: DocumentChunk[],
    report: SourceDocumentReport
  ): Promise<DocumentChunk[]> {
    const provider = this.modelProvider ?? createModelProvider();
    const updatedChunks: DocumentChunk[] = [];

    for (const chunk of chunks) {
      try {
        const embedding = await provider.embedText({ text: chunk.text });
        const updated = await this.repository.updateChunkEmbedding(db, chunk.id, embedding.model, {
          values: embedding.embedding
        });
        updatedChunks.push(updated ?? chunk);
      } catch (error) {
        report.embeddingFailures.push({
          chunkIndex: chunk.chunkIndex,
          reason: error instanceof Error ? error.message : String(error)
        });
        updatedChunks.push(chunk);
      }
    }

    return updatedChunks;
  }

  private requireDb(): Queryable {
    if (!this.db) {
      throw new Error("Database connection is required for source document operations.");
    }

    return this.db;
  }
}

export function formatSourceDocumentReport(report: SourceDocumentReport): string {
  const lines = [
    "Source document report",
    `Source ID: ${report.sourceId}`,
    `File: ${report.filePath}`,
    `Content type: ${report.contentType}`,
    `Raw characters: ${report.rawCharacterCount}`,
    `Cleaned characters: ${report.cleanedCharacterCount}`,
    `Chunk count: ${report.chunkCount}`,
    `Target words: ${report.targetWords}`,
    `Overlap words: ${report.overlapWords}`,
    `Embedded: ${report.embedded ? "yes" : "no"}`,
    `Embedding failures: ${report.embeddingFailures.length}`,
    `Source document ID: ${report.sourceDocumentId ?? "dry-run"}`
  ];

  if (report.embeddingFailures.length > 0) {
    lines.push("", "Embedding failures:");

    for (const failure of report.embeddingFailures) {
      lines.push(`- Chunk ${failure.chunkIndex}: ${failure.reason}`);
    }
  }

  return lines.join("\n");
}

function createInitialReport(
  input: AddSourceDocumentInput,
  rawText: string,
  cleanedText: string,
  chunkCount: number,
  targetWords: number,
  overlapWords: number
): SourceDocumentReport {
  return {
    sourceId: input.sourceId,
    filePath: input.filePath,
    contentType: input.contentType,
    rawCharacterCount: rawText.length,
    cleanedCharacterCount: cleanedText.length,
    chunkCount,
    targetWords,
    overlapWords,
    embedded: Boolean(input.embed && !input.dryRun),
    embeddingFailures: []
  };
}

function validateAddSourceDocumentInput(input: AddSourceDocumentInput): void {
  if (!input.sourceId.trim()) {
    throw new Error("sourceId is required.");
  }

  if (!input.filePath.trim()) {
    throw new Error("filePath is required.");
  }

  if (!input.contentType.trim()) {
    throw new Error("contentType is required.");
  }
}

function resolveChunkingOptions(
  targetWords: number | undefined,
  overlapWords: number | undefined
): { targetWords: number; overlapWords: number } {
  const defaults = getDefaultChunkingOptions();

  return {
    targetWords: Number.isInteger(targetWords) && targetWords !== undefined && targetWords > 0
      ? targetWords
      : defaults.targetWords,
    overlapWords: Number.isInteger(overlapWords) && overlapWords !== undefined && overlapWords >= 0
      ? overlapWords
      : defaults.overlapWords
  };
}
