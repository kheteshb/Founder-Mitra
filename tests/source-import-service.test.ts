import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

import type { SourceImportRepository } from "../src/modules/sources";
import { importSourcesFromFile } from "../src/modules/sources";
import type { CreateSourceInput, Source, UpdateSourceInput } from "../src/db/repositories/sources";
import type { Queryable } from "../src/db/repositories/types";

const fixturesDir = join(process.cwd(), "tests", "fixtures");
const fakeDb = {} as Queryable;

class InMemorySourceRepository implements SourceImportRepository {
  public readonly sourcesByUrl = new Map<string, Source>();

  public createCalls = 0;

  public updateCalls = 0;

  public async getSourceByUrl(_db: Queryable, url: string): Promise<Source | null> {
    return this.sourcesByUrl.get(url) ?? null;
  }

  public async createSource(_db: Queryable, input: CreateSourceInput): Promise<Source> {
    this.createCalls += 1;
    const source = makeSource(input, `source-${this.createCalls}`);
    if (source.url) {
      this.sourcesByUrl.set(source.url, source);
    }
    return source;
  }

  public async updateSource(_db: Queryable, id: string, input: UpdateSourceInput): Promise<Source | null> {
    this.updateCalls += 1;
    const existing = Array.from(this.sourcesByUrl.values()).find((source) => source.id === id);

    if (!existing) {
      return null;
    }

    const updated = makeSource(
      {
        ...existing,
        ...input,
        title: input.title ?? existing.title,
        url: input.url ?? existing.url
      },
      id
    );
    if (existing.url) {
      this.sourcesByUrl.delete(existing.url);
    }

    if (updated.url) {
      this.sourcesByUrl.set(updated.url, updated);
    }
    return updated;
  }
}

test("import service imports valid JSON", async () => {
  const repository = new InMemorySourceRepository();
  const report = await importSourcesFromFile({
    filePath: join(fixturesDir, "sources-valid.json"),
    db: fakeDb,
    repository
  });

  assert.equal(report.totalRows, 2);
  assert.equal(report.validRows, 2);
  assert.equal(report.inserted, 2);
  assert.equal(report.invalidRows.length, 0);
  assert.ok(repository.sourcesByUrl.has("https://example.com/sam-altman-interview"));
});

test("import service imports valid CSV", async () => {
  const repository = new InMemorySourceRepository();
  const report = await importSourcesFromFile({
    filePath: join(fixturesDir, "sources-valid.csv"),
    db: fakeDb,
    repository
  });

  assert.equal(report.inserted, 2);
  assert.ok(repository.sourcesByUrl.has("https://example.com/blog-essay"));
  assert.ok(repository.sourcesByUrl.has("https://example.com/profile?ref=keep"));
});

test("import service skips duplicate database URL by default", async () => {
  const repository = new InMemorySourceRepository();
  repository.sourcesByUrl.set(
    "https://example.com/sam-altman-interview",
    makeSource({
      title: "Existing Interview",
      url: "https://example.com/sam-altman-interview"
    }, "existing-source")
  );

  const report = await importSourcesFromFile({
    filePath: join(fixturesDir, "sources-valid.json"),
    db: fakeDb,
    repository
  });

  assert.equal(report.inserted, 1);
  assert.equal(report.updated, 0);
  assert.equal(report.skippedDuplicates.length, 1);
  assert.equal(report.skippedDuplicates[0]?.reason, "duplicate_in_database");
});

test("dry run validates but does not write", async () => {
  const repository = new InMemorySourceRepository();
  const report = await importSourcesFromFile({
    filePath: join(fixturesDir, "sources-valid.json"),
    dryRun: true,
    repository
  });

  assert.equal(report.validRows, 2);
  assert.equal(report.inserted, 0);
  assert.equal(repository.createCalls, 0);
});

test("invalid rows appear in report", async () => {
  const report = await importSourcesFromFile({
    filePath: join(fixturesDir, "sources-invalid.json"),
    dryRun: true
  });

  assert.equal(report.totalRows, 3);
  assert.equal(report.validRows, 0);
  assert.equal(report.invalidRows.length, 3);
});

test("update-existing updates duplicate database URLs", async () => {
  const repository = new InMemorySourceRepository();
  repository.sourcesByUrl.set(
    "https://example.com/sam-altman-interview",
    makeSource({
      title: "Existing Interview",
      url: "https://example.com/sam-altman-interview"
    }, "existing-source")
  );

  const report = await importSourcesFromFile({
    filePath: join(fixturesDir, "sources-valid.json"),
    db: fakeDb,
    repository,
    updateExisting: true
  });

  assert.equal(report.inserted, 1);
  assert.equal(report.updated, 1);
  assert.equal(repository.sourcesByUrl.get("https://example.com/sam-altman-interview")?.title, "Sample Sam Altman Interview");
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
