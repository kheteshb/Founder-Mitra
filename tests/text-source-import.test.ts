import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CreateSourceInput, Source, UpdateSourceInput } from "../src/db/repositories/sources";
import type { Queryable } from "../src/db/repositories/types";
import {
  backfillSourceMainText,
  deriveTitleFromFilename,
  findTextFiles,
  hashText,
  importTextSourcesFromFolder,
  prepareTextSourceFile,
  type SourceMainTextBackfillRepository,
  type TextSourceImportRepository
} from "../src/modules/sources";

const fixturesDir = join(process.cwd(), "tests", "fixtures", "text sources");
const fakeDb = {
  async query() {
    return {
      rows: [{
        total_sources: "0",
        total_persona_sources: "0",
        source_type_count: "0",
        rows_with_main_text: "0",
        rows_with_null_url: "0"
      }],
      rowCount: 1,
      command: "SELECT",
      oid: 0,
      fields: []
    };
  }
} as unknown as Queryable;

class InMemoryTextSourceRepository implements TextSourceImportRepository {
  public readonly sources = new Map<string, Source>();

  public createCalls = 0;

  public updateCalls = 0;

  public async getSourceByContentHash(
    _db: Queryable,
    contentHash: string,
    personaId?: string
  ): Promise<Source | null> {
    return Array.from(this.sources.values()).find((source) => {
      return source.rawMetadataJson.content_hash === contentHash
        && (!personaId || source.personaId === personaId);
    }) ?? null;
  }

  public async getSourceByPersonaTitleAndType(
    _db: Queryable,
    input: { personaId: string; title: string; sourceType: string }
  ): Promise<Source | null> {
    return Array.from(this.sources.values()).find((source) => {
      return source.personaId === input.personaId
        && source.title.toLowerCase() === input.title.toLowerCase()
        && source.sourceType === input.sourceType;
    }) ?? null;
  }

  public async getSourceByVideoId(_db: Queryable, input: { personaId: string; videoId: string }): Promise<Source | null> {
    return Array.from(this.sources.values()).find((source) => {
      return source.personaId === input.personaId
        && source.rawMetadataJson.video_id === input.videoId;
    }) ?? null;
  }

  public async createSource(_db: Queryable, input: CreateSourceInput): Promise<Source> {
    this.createCalls += 1;
    const source = makeSource(input, `source-${this.createCalls}`);
    this.sources.set(source.id, source);
    return source;
  }

  public async updateSource(_db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null> {
    this.updateCalls += 1;
    const existing = this.sources.get(id);

    if (!existing) {
      return null;
    }

    const updated = makeSource(
      {
        ...existing,
        ...input,
        title: input.title ?? existing.title
      },
      id
    );
    this.sources.set(id, updated);
    return updated;
  }
}

class InMemoryBackfillRepository implements SourceMainTextBackfillRepository {
  public readonly sources = new Map<string, Source>();

  public updateCalls = 0;

  public async listLocalTextSources(_db: Queryable): Promise<Source[]> {
    return Array.from(this.sources.values());
  }

  public async updateSource(_db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null> {
    this.updateCalls += 1;
    const existing = this.sources.get(id);

    if (!existing) {
      return null;
    }

    const updated = makeSource(
      {
        ...existing,
        ...input,
        title: input.title ?? existing.title,
        rawMetadataJson: input.rawMetadataJson ?? existing.rawMetadataJson
      },
      id
    );
    this.sources.set(id, updated);
    return updated;
  }
}

test("text source importer handles folder paths with spaces and recursive txt files", async () => {
  const files = await findTextFiles(fixturesDir);

  assert.equal(files.length, 3);
  assert.ok(files.every((file) => file.endsWith(".txt")));
  assert.ok(files.some((file) => file.includes("nested")));
});

test("text source importer derives readable titles from filenames", () => {
  assert.equal(deriveTitleFromFilename("how-to-be-successful.txt"), "How To Be Successful");
  assert.equal(deriveTitleFromFilename("sam_altman_startup_advice.txt"), "Sam Altman Startup Advice");
});

test("text source importer uses sidecar JSON metadata", async () => {
  const prepared = await prepareTextSourceFile(join(fixturesDir, "how-to-be-successful.txt"), {
    personaId: "sama",
    sourceType: "essay",
    primaryOrSecondary: "primary",
    includeInCorpus: "yes",
    importedAt: new Date("2026-05-12T00:00:00Z")
  });

  assert.ok(!("errors" in prepared));
  assert.equal(prepared.title, "How To Be Successful Sidecar");
  assert.equal(prepared.sourceInput.url, "https://example.com/how-to-be-successful");
  assert.equal(prepared.sourceInput.sourceName, "Sample Blog");
  assert.deepEqual(prepared.sourceInput.topicTags, ["ambition", "founders"]);
  assert.equal(prepared.sourceInput.relevanceScore, 9);
});

test("text source importer stores main_text and applies persona/source type defaults", async () => {
  const repository = new InMemoryTextSourceRepository();
  const report = await importTextSourcesFromFolder({
    folderPath: fixturesDir,
    db: fakeDb,
    repository
  });

  const sources = Array.from(repository.sources.values());

  assert.equal(report.totalTxtFilesFound, 3);
  assert.equal(report.inserted, 2);
  assert.equal(report.skippedDuplicates.length, 1);
  assert.equal(sources[0]?.personaId, "sama");
  assert.ok(sources.every((source) => source.sourceType === "essay"));
  assert.ok(sources.every((source) => source.primaryOrSecondary === "primary"));
  assert.ok(sources.every((source) => source.includeInCorpus === "yes"));
  assert.ok(sources.every((source) => source.mainText && source.mainText.length > 0));
  assert.equal(sources.some((source) => source.mainText === source.rawMetadataJson.original_file_path), false);
});

test("text source importer stores exact full file content in main_text", async () => {
  const filePath = join(fixturesDir, "nested", "sam_altman_startup_advice.txt");
  const fileContent = await fs.readFile(filePath, "utf8");
  const prepared = await prepareTextSourceFile(filePath, {
    personaId: "sama",
    sourceType: "essay",
    primaryOrSecondary: "primary",
    includeInCorpus: "yes",
    importedAt: new Date("2026-05-12T00:00:00Z")
  });

  assert.ok(!("errors" in prepared));
  assert.equal(prepared.sourceInput.mainText, fileContent);
  assert.notEqual(prepared.sourceInput.mainText, filePath);
  assert.notEqual(prepared.sourceInput.mainText, prepared.title);
});

test("text source importer dedupes by content_hash", async () => {
  const repository = new InMemoryTextSourceRepository();
  const content = "Build something users love.\n\nMove quickly and keep the product loop tight.\n";
  const existing = makeSource({
    title: "Existing Startup Advice",
    personaId: "sama",
    sourceType: "essay",
    rawMetadataJson: {
      content_hash: hashText(content)
    },
    mainText: content
  }, "existing-source");
  repository.sources.set(existing.id, existing);

  const report = await importTextSourcesFromFolder({
    folderPath: fixturesDir,
    db: fakeDb,
    repository
  });

  assert.equal(report.skippedDuplicates.some((duplicate) => {
    return duplicate.reason === "duplicate_in_database_content_hash";
  }), true);
});

test("text source importer skips secondary duplicate by persona title and source type", async () => {
  const repository = new InMemoryTextSourceRepository();
  const existing = makeSource({
    title: "Sam Altman Startup Advice",
    personaId: "sama",
    sourceType: "essay",
    mainText: "Different text."
  }, "existing-title");
  repository.sources.set(existing.id, existing);

  const report = await importTextSourcesFromFolder({
    folderPath: fixturesDir,
    db: fakeDb,
    repository
  });

  assert.equal(report.skippedDuplicates.some((duplicate) => {
    return duplicate.reason === "duplicate_in_database_title";
  }), true);
});

test("text source importer dry-run writes nothing", async () => {
  const repository = new InMemoryTextSourceRepository();
  const report = await importTextSourcesFromFolder({
    folderPath: fixturesDir,
    db: fakeDb,
    repository,
    dryRun: true,
    personaId: "sama",
    sourceType: "essay"
  });

  assert.equal(report.inserted, 0);
  assert.equal(report.updated, 0);
  assert.equal(repository.createCalls, 0);
  assert.equal(repository.updateCalls, 0);
  assert.equal(repository.sources.size, 0);
});

test("text source importer update-existing updates duplicate source without creating", async () => {
  const repository = new InMemoryTextSourceRepository();
  const existing = makeSource({
    title: "Sam Altman Startup Advice",
    personaId: "sama",
    sourceType: "essay",
    mainText: "Old text."
  }, "existing-title");
  repository.sources.set(existing.id, existing);

  const report = await importTextSourcesFromFolder({
    folderPath: fixturesDir,
    db: fakeDb,
    repository,
    updateExisting: true
  });

  assert.equal(report.updated, 1);
  assert.equal(repository.sources.get("existing-title")?.mainText?.includes("Build something users love."), true);
});

test("text source importer parses YouTube video id filenames", async () => {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "sama yt sources "));
  const filePath = join(folderPath, "Great_Talk_youtube__abc123_XYZ.txt");
  await fs.writeFile(filePath, "Full transcript body.", "utf8");
  const repository = new InMemoryTextSourceRepository();

  const report = await importTextSourcesFromFolder({
    folderPath,
    db: fakeDb,
    repository,
    sourceType: "youtube_transcript",
    primaryOrSecondary: "primary",
    includeInCorpus: "yes"
  });
  const source = Array.from(repository.sources.values())[0];

  assert.equal(report.inserted, 1);
  assert.equal(source?.title, "Great Talk");
  assert.equal(source?.url, "https://www.youtube.com/watch?v=abc123_XYZ");
  assert.equal(source?.rawMetadataJson.video_id, "abc123_XYZ");
  assert.equal(source?.rawMetadataJson.youtube_url, "https://www.youtube.com/watch?v=abc123_XYZ");
  assert.equal(source?.mainText, "Full transcript body.");
});

test("text source importer dedupes YouTube transcript by video id", async () => {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "sama yt sources "));
  await fs.writeFile(join(folderPath, "Great_Talk_youtube__abc123_XYZ.txt"), "Different transcript body.", "utf8");
  const repository = new InMemoryTextSourceRepository();
  const existing = makeSource({
    title: "Existing Great Talk",
    personaId: "sama",
    sourceType: "youtube_transcript",
    mainText: "Existing complete transcript body that is long enough to avoid repair.".repeat(20),
    rawMetadataJson: {
      imported_from: "local_txt",
      video_id: "abc123_XYZ"
    }
  }, "existing-video");
  repository.sources.set(existing.id, existing);

  const report = await importTextSourcesFromFolder({
    folderPath,
    db: fakeDb,
    repository,
    sourceType: "youtube_transcript"
  });

  assert.equal(report.inserted, 0);
  assert.equal(report.skippedDuplicates.length, 1);
  assert.equal(report.skippedDuplicates[0]?.reason, "duplicate_in_database_video_id");
});

test("text source importer repairs duplicate with incomplete main_text instead of inserting", async () => {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "sama repair sources "));
  const filePath = join(folderPath, "Repair_Me.txt");
  const fullText = "This is the full source text. ".repeat(40);
  await fs.writeFile(filePath, fullText, "utf8");
  const repository = new InMemoryTextSourceRepository();
  const existing = makeSource({
    title: "Repair Me",
    personaId: "sama",
    sourceType: "essay",
    mainText: "Repair Me",
    rawMetadataJson: {
      imported_from: "local_txt",
      content_hash: hashText(fullText)
    }
  }, "existing-incomplete");
  repository.sources.set(existing.id, existing);

  const report = await importTextSourcesFromFolder({
    folderPath,
    db: fakeDb,
    repository,
    sourceType: "essay"
  });

  assert.equal(report.inserted, 0);
  assert.equal(report.updatedExistingIncomplete, 1);
  assert.equal(repository.sources.get(existing.id)?.mainText, fullText);
});

test("source main_text backfill updates incomplete main_text and verifies exact match", async () => {
  const { folderPath, filePath, content } = await createTempTextSourceFolder();
  const repository = new InMemoryBackfillRepository();
  const source = makeSource({
    title: "How To Be Successful",
    personaId: "sama",
    sourceType: "essay",
    mainText: "How To Be Successful",
    rawMetadataJson: {
      imported_from: "local_txt",
      original_file_path: filePath,
      file_name: "how-to-be-successful.txt",
      file_size_bytes: content.length,
      content_hash: hashText("old")
    }
  }, "source-to-backfill");
  repository.sources.set(source.id, source);

  const report = await backfillSourceMainText({
    folderPath,
    db: fakeDb,
    repository
  });

  assert.equal(report.rowsNeedingUpdate, 1);
  assert.equal(report.rowsUpdated, 1);
  assert.equal(repository.sources.get(source.id)?.mainText, content);
  assert.equal(repository.sources.get(source.id)?.rawMetadataJson.content_hash, hashText(content));
});

test("source main_text backfill skips already-correct main_text", async () => {
  const { folderPath, filePath, content } = await createTempTextSourceFolder();
  const repository = new InMemoryBackfillRepository();
  const source = makeSource({
    title: "How To Be Successful",
    personaId: "sama",
    sourceType: "essay",
    mainText: content,
    rawMetadataJson: {
      imported_from: "local_txt",
      original_file_path: filePath,
      content_hash: hashText(content)
    }
  }, "source-correct");
  repository.sources.set(source.id, source);

  const report = await backfillSourceMainText({
    folderPath,
    db: fakeDb,
    repository
  });

  assert.equal(report.rowsAlreadyCorrect, 1);
  assert.equal(report.rowsUpdated, 0);
  assert.equal(repository.updateCalls, 0);
});

test("source main_text backfill reports missing files", async () => {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "sama text sources "));
  const repository = new InMemoryBackfillRepository();
  const source = makeSource({
    title: "Missing Source",
    personaId: "sama",
    sourceType: "essay",
    mainText: null,
    rawMetadataJson: {
      imported_from: "local_txt",
      original_file_path: join(folderPath, "missing.txt")
    }
  }, "source-missing");
  repository.sources.set(source.id, source);

  const report = await backfillSourceMainText({
    folderPath,
    db: fakeDb,
    repository
  });

  assert.equal(report.filesMissing, 1);
  assert.equal(report.rowsSkipped, 1);
  assert.equal(report.errors.length, 0);
});

test("source main_text backfill dry-run writes nothing", async () => {
  const { folderPath, filePath, content } = await createTempTextSourceFolder();
  const repository = new InMemoryBackfillRepository();
  const source = makeSource({
    title: "How To Be Successful",
    personaId: "sama",
    sourceType: "essay",
    mainText: "short",
    rawMetadataJson: {
      imported_from: "local_txt",
      original_file_path: filePath
    }
  }, "source-dry-run");
  repository.sources.set(source.id, source);

  const report = await backfillSourceMainText({
    folderPath,
    db: fakeDb,
    repository,
    dryRun: true
  });

  assert.equal(report.rowsNeedingUpdate, 1);
  assert.equal(report.rowsUpdated, 0);
  assert.equal(repository.updateCalls, 0);
  assert.equal(repository.sources.get(source.id)?.mainText, "short");
  assert.notEqual(repository.sources.get(source.id)?.mainText, content);
});

function makeSource(input: CreateSourceInput, id: string): Source {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id,
    personaId: input.personaId ?? "sama",
    title: input.title,
    url: input.url ?? null,
    sourceName: input.sourceName ?? null,
    authorOrHost: input.authorOrHost ?? null,
    publishedAt: input.publishedAt ? new Date(input.publishedAt) : null,
    sourceType: input.sourceType ?? null,
    primaryOrSecondary: input.primaryOrSecondary ?? null,
    transcriptAvailable: input.transcriptAvailable ?? false,
    transcriptUrl: input.transcriptUrl ?? null,
    videoAudioUrl: input.videoAudioUrl ?? null,
    approximateLength: input.approximateLength ?? null,
    topicTags: input.topicTags ?? [],
    relevanceScore: input.relevanceScore ?? null,
    includeInCorpus: input.includeInCorpus ?? "maybe",
    inclusionReason: input.inclusionReason ?? null,
    mainText: input.mainText ?? null,
    rawMetadataJson: input.rawMetadataJson ?? {},
    createdAt: now,
    updatedAt: now
  };
}

async function createTempTextSourceFolder(): Promise<{ folderPath: string; filePath: string; content: string }> {
  const folderPath = await fs.mkdtemp(join(tmpdir(), "sama text sources "));
  const filePath = join(folderPath, "how-to-be-successful.txt");
  const content = "How To Be Successful\n====================\n\nThis is the full essay body.\nIt has multiple lines.\n";
  await fs.writeFile(filePath, content, "utf8");
  return { folderPath, filePath, content };
}
