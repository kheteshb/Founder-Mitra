import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";

import {
  createSource,
  getSourceByContentHash,
  getSourceByPersonaTitleAndType,
  getSourceByVideoId,
  updateSource,
  type Source
} from "../../db/repositories/sources";
import type { JsonObject, Queryable } from "../../db/repositories/types";
import type {
  InvalidTextSourceFile,
  PreparedTextSourceFile,
  TextSourceImportOptions,
  TextSourceImportReport,
  TextSourceImportRepository,
  TextSourceImportVerification,
  TextSourceSidecarMetadata
} from "./textSourceImportTypes";

const defaultRepository: TextSourceImportRepository = {
  getSourceByContentHash,
  getSourceByPersonaTitleAndType,
  getSourceByVideoId,
  createSource,
  updateSource
};

export async function importTextSourcesFromFolder(
  options: TextSourceImportOptions
): Promise<TextSourceImportReport> {
  const personaId = options.personaId?.trim() || "sama";
  const sourceType = options.sourceType?.trim() || "essay";
  const primaryOrSecondary = options.primaryOrSecondary?.trim() || "primary";
  const includeInCorpus = options.includeInCorpus?.trim() || "yes";
  const folderPath = resolve(options.folderPath);
  const importedAt = options.importedAt ?? new Date();
  const repository = options.repository ?? defaultRepository;
  const txtFiles = await findTextFiles(folderPath);
  const preparedFiles: PreparedTextSourceFile[] = [];
  const invalidFiles: InvalidTextSourceFile[] = [];

  for (const filePath of txtFiles) {
    const prepared = await prepareTextSourceFile(filePath, {
      personaId,
      sourceType,
      primaryOrSecondary,
      includeInCorpus,
      importedAt
    });

    if ("errors" in prepared) {
      invalidFiles.push(prepared);
    } else {
      preparedFiles.push(prepared);
    }
  }

  const report: TextSourceImportReport = {
    folderPath,
    personaId,
    sourceType,
    dryRun: Boolean(options.dryRun),
    updateExisting: Boolean(options.updateExisting),
    totalTxtFilesFound: txtFiles.length,
    validFiles: preparedFiles.length,
    inserted: 0,
    updated: 0,
    updatedExistingIncomplete: 0,
    skippedDuplicates: [],
    invalidFiles,
    totalCharactersImported: 0,
    averageCharactersPerSource: 0,
    errors: []
  };

  const seenHashes = new Set<string>();
  const seenTitleKeys = new Set<string>();
  const seenVideoIds = new Set<string>();

  for (const file of preparedFiles) {
    if (seenHashes.has(file.contentHash)) {
      report.skippedDuplicates.push({
        filePath: file.filePath,
        title: file.title,
        contentHash: file.contentHash,
        reason: "duplicate_in_folder_content_hash"
      });
      continue;
    }

    seenHashes.add(file.contentHash);

    const titleKey = makeTitleDedupeKey(personaId, file.title, sourceType);
    if (seenTitleKeys.has(titleKey)) {
      report.skippedDuplicates.push({
        filePath: file.filePath,
        title: file.title,
        contentHash: file.contentHash,
        reason: "duplicate_in_folder_title"
      });
      continue;
    }

    seenTitleKeys.add(titleKey);

    if (file.videoId) {
      if (seenVideoIds.has(file.videoId)) {
        report.skippedDuplicates.push({
          filePath: file.filePath,
          title: file.title,
          contentHash: file.contentHash,
          reason: "duplicate_in_folder_video_id"
        });
        continue;
      }

      seenVideoIds.add(file.videoId);
    }

    try {
      const existing = options.db
        ? await findExistingTextSource(options.db, repository, file, personaId, sourceType)
        : null;

      if (existing) {
        if (isExistingMainTextIncomplete(existing.source, file.content)) {
          report.updated += 1;
          report.updatedExistingIncomplete += 1;
          report.totalCharactersImported += file.characterCount;
          if (!options.dryRun && options.db) {
            await updateExistingTextSource(options.db, repository, existing.source, file);
          }
        } else if (options.updateExisting && options.dryRun) {
          report.updated += 1;
          report.totalCharactersImported += file.characterCount;
        } else if (options.updateExisting && options.db) {
          await repository.updateSource(options.db, existing.source.id, file.sourceInput);
          report.updated += 1;
          report.totalCharactersImported += file.characterCount;
        } else {
          report.skippedDuplicates.push({
            filePath: file.filePath,
            title: file.title,
            contentHash: file.contentHash,
            existingSourceId: existing.source.id,
            reason: existing.reason
          });
        }
        continue;
      }

      if (options.dryRun) {
        report.totalCharactersImported += file.characterCount;
        continue;
      }

      if (!options.db) {
        throw new Error("Database connection is required unless --dry-run is used without duplicate checks.");
      }

      await repository.createSource(options.db, file.sourceInput);
      report.inserted += 1;
      report.totalCharactersImported += file.characterCount;
    } catch (error) {
      report.errors.push(formatTextImportError(file.filePath, error));
    }
  }

  const writtenOrWouldWrite = options.dryRun ? report.validFiles - report.skippedDuplicates.length : report.inserted + report.updated;
  report.averageCharactersPerSource = writtenOrWouldWrite > 0
    ? Math.round(report.totalCharactersImported / writtenOrWouldWrite)
    : 0;

  if (options.db) {
    report.verification = await getTextSourceImportVerification(
      options.db,
      personaId,
      sourceType,
      report.skippedDuplicates.length
    );
  }

  return report;
}

export async function findTextFiles(folderPath: string): Promise<string[]> {
  const entries = await fs.readdir(folderPath, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = join(folderPath, entry.name);

    if (entry.isDirectory()) {
      files.push(...await findTextFiles(fullPath));
      continue;
    }

    if (entry.isFile() && extname(entry.name).toLowerCase() === ".txt") {
      files.push(fullPath);
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

export async function prepareTextSourceFile(
  filePath: string,
  options: {
    personaId: string;
    sourceType: string;
    primaryOrSecondary: string;
    includeInCorpus: string;
    importedAt: Date;
  }
): Promise<PreparedTextSourceFile | InvalidTextSourceFile> {
  const errors: string[] = [];
  const fileName = basename(filePath);

  try {
    const [stat, content, sidecar] = await Promise.all([
      fs.stat(filePath),
      fs.readFile(filePath, "utf8"),
      readSidecarMetadata(filePath)
    ]);

    const trimmedContent = content.trim();
    if (!trimmedContent) {
      errors.push("file content is empty");
    }

    if (sidecar.errors.length > 0) {
      errors.push(...sidecar.errors);
    }

    const metadata = sidecar.metadata ?? {};
    const normalized = normalizeSidecarMetadata(metadata, errors);
    const youtubeMetadata = options.sourceType === "youtube_transcript"
      ? parseYoutubeFilename(fileName)
      : null;
    const title = normalized.title || youtubeMetadata?.title || deriveTitleFromFilename(fileName);
    const url = normalized.url ?? youtubeMetadata?.youtubeUrl ?? null;

    if (!title) {
      errors.push("title could not be derived");
    }

    const contentHash = hashText(content);
    const rawMetadataJson: JsonObject = {
      original_file_path: filePath,
      file_name: fileName,
      file_size_bytes: stat.size,
      imported_from: "local_txt",
      content_hash: contentHash,
      imported_at: options.importedAt.toISOString()
    };

    if (youtubeMetadata) {
      rawMetadataJson.video_id = youtubeMetadata.videoId;
      rawMetadataJson.youtube_url = youtubeMetadata.youtubeUrl;
    }

    if (sidecar.metadata) {
      rawMetadataJson.sidecar_metadata = sidecar.metadata as JsonObject;
    }

    if (errors.length > 0) {
      return {
        filePath,
        fileName,
        errors
      };
    }

    return {
      filePath,
      fileName,
      fileSizeBytes: stat.size,
      title,
      content,
      contentHash,
      videoId: youtubeMetadata?.videoId,
      characterCount: content.length,
      rawMetadataJson,
      sourceInput: {
        personaId: options.personaId,
        title,
        url,
        sourceName: normalized.sourceName,
        authorOrHost: normalized.authorOrHost,
        publishedAt: normalized.publishedAt,
        sourceType: options.sourceType,
        primaryOrSecondary: options.primaryOrSecondary,
        transcriptAvailable: Boolean(normalized.transcriptUrl),
        transcriptUrl: normalized.transcriptUrl,
        videoAudioUrl: normalized.videoAudioUrl,
        topicTags: normalized.topicTags,
        relevanceScore: normalized.relevanceScore,
        includeInCorpus: options.includeInCorpus,
        mainText: content,
        rawMetadataJson
      }
    };
  } catch (error) {
    return {
      filePath,
      fileName,
      errors: [error instanceof Error ? error.message : String(error)]
    };
  }
}

export function deriveTitleFromFilename(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]+$/, "");
  const normalized = withoutExtension
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized
    .split(" ")
    .filter(Boolean)
    .map(titleCaseWord)
    .join(" ");
}

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function formatTextSourceImportReport(report: TextSourceImportReport): string {
  const lines = [
    "Text source import report",
    `Folder: ${report.folderPath}`,
    `Persona ID: ${report.personaId}`,
    `Source type: ${report.sourceType}`,
    `Dry run: ${report.dryRun ? "yes" : "no"}`,
    `Update existing: ${report.updateExisting ? "yes" : "no"}`,
    `Total txt files found: ${report.totalTxtFilesFound}`,
    `Valid files: ${report.validFiles}`,
    `Inserted: ${report.inserted}`,
    `Updated existing incomplete: ${report.updatedExistingIncomplete}`,
    `Updated: ${report.updated}`,
    `Skipped duplicates: ${report.skippedDuplicates.length}`,
    `Invalid empty files: ${report.invalidFiles.length}`,
    `Total characters imported: ${report.totalCharactersImported}`,
    `Average characters per source: ${report.averageCharactersPerSource}`,
    `Errors: ${report.errors.length}`
  ];

  if (report.verification) {
    lines.push(
      "",
      "Verification",
      `Total sources: ${report.verification.totalSources}`,
      `Total sources for persona_id=${report.personaId}: ${report.verification.totalPersonaSources}`,
      `${report.sourceType} count: ${report.verification.sourceTypeCount}`,
      `Rows with main_text: ${report.verification.rowsWithMainText}`,
      `Rows with null url: ${report.verification.rowsWithNullUrl}`,
      `Duplicate count skipped: ${report.verification.duplicateCountSkipped}`
    );
  }

  if (report.skippedDuplicates.length > 0) {
    lines.push("", "Skipped duplicates:");
    for (const duplicate of report.skippedDuplicates) {
      const sourceLabel = duplicate.existingSourceId ? ` existing=${duplicate.existingSourceId}` : "";
      lines.push(`- ${duplicate.title} (${duplicate.filePath}) - ${duplicate.reason}${sourceLabel}`);
    }
  }

  if (report.invalidFiles.length > 0) {
    lines.push("", "Invalid files:");
    for (const invalid of report.invalidFiles) {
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

async function findExistingTextSource(
  db: Queryable,
  repository: TextSourceImportRepository,
  file: PreparedTextSourceFile,
  personaId: string,
  sourceType: string
): Promise<{
  source: Source;
  reason: "duplicate_in_database_content_hash" | "duplicate_in_database_title" | "duplicate_in_database_video_id";
} | null> {
  const byHash = await repository.getSourceByContentHash(db, file.contentHash, personaId);
  if (byHash) {
    return {
      source: byHash,
      reason: "duplicate_in_database_content_hash"
    };
  }

  const byTitle = await repository.getSourceByPersonaTitleAndType(db, {
    personaId,
    title: file.title,
    sourceType
  });
  if (byTitle) {
    return {
      source: byTitle,
      reason: "duplicate_in_database_title"
    };
  }

  if (file.videoId) {
    const byVideoId = await repository.getSourceByVideoId(db, {
      personaId,
      videoId: file.videoId
    });
    if (byVideoId) {
      return {
        source: byVideoId,
        reason: "duplicate_in_database_video_id"
      };
    }
  }

  return null;
}

async function updateExistingTextSource(
  db: Queryable,
  repository: TextSourceImportRepository,
  source: Source,
  file: PreparedTextSourceFile
): Promise<void> {
  await repository.updateSource(db, source.id, {
    mainText: file.content,
    rawMetadataJson: {
      ...source.rawMetadataJson,
      ...file.rawMetadataJson,
      main_text_repaired_at: new Date().toISOString()
    }
  });
}

function isExistingMainTextIncomplete(source: Source, fullText: string): boolean {
  const current = source.mainText;

  if (current === fullText) {
    return false;
  }

  if (!current || !current.trim()) {
    return true;
  }

  const originalFilePath = typeof source.rawMetadataJson.original_file_path === "string"
    ? source.rawMetadataJson.original_file_path
    : "";

  if (current === source.title || (originalFilePath && current === originalFilePath)) {
    return true;
  }

  return current.length < 500 && fullText.length >= 500;
}

async function getTextSourceImportVerification(
  db: Queryable,
  personaId: string,
  sourceType: string,
  duplicateCountSkipped: number
): Promise<TextSourceImportVerification> {
  const result = await db.query<{
    total_sources: string;
    total_persona_sources: string;
    source_type_count: string;
    rows_with_main_text: string;
    rows_with_null_url: string;
  }>(
    `
      select
        count(*)::text as total_sources,
        count(*) filter (where persona_id = $1)::text as total_persona_sources,
        count(*) filter (where persona_id = $1 and source_type = $2)::text as source_type_count,
        count(*) filter (
          where persona_id = $1
            and source_type = $2
            and main_text is not null
            and length(main_text) > 0
        )::text as rows_with_main_text,
        count(*) filter (where persona_id = $1 and source_type = $2 and url is null)::text as rows_with_null_url
      from sources
    `,
    [personaId, sourceType]
  );

  const row = result.rows[0];
  return {
    totalSources: Number(row?.total_sources ?? 0),
    totalPersonaSources: Number(row?.total_persona_sources ?? 0),
    sourceTypeCount: Number(row?.source_type_count ?? 0),
    rowsWithMainText: Number(row?.rows_with_main_text ?? 0),
    rowsWithNullUrl: Number(row?.rows_with_null_url ?? 0),
    duplicateCountSkipped
  };
}

async function readSidecarMetadata(filePath: string): Promise<{
  metadata?: TextSourceSidecarMetadata;
  errors: string[];
}> {
  const sidecarPath = join(dirname(filePath), `${basename(filePath, extname(filePath))}.json`);

  try {
    const raw = await fs.readFile(sidecarPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { errors: [`sidecar ${sidecarPath} must contain a JSON object`] };
    }

    return {
      metadata: parsed as TextSourceSidecarMetadata,
      errors: []
    };
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return { errors: [] };
    }

    return {
      errors: [`sidecar ${sidecarPath} could not be read: ${error instanceof Error ? error.message : String(error)}`]
    };
  }
}

function normalizeSidecarMetadata(
  metadata: TextSourceSidecarMetadata,
  errors: string[]
): {
  title?: string;
  url: string | null;
  sourceName: string | null;
  authorOrHost: string | null;
  publishedAt: string | null;
  topicTags: string[];
  relevanceScore: number | null;
  transcriptUrl: string | null;
  videoAudioUrl: string | null;
} {
  return {
    title: normalizeOptionalText(metadata.title),
    url: normalizeOptionalUrl(metadata.url, "url", errors),
    sourceName: normalizeOptionalText(metadata.source_name) ?? null,
    authorOrHost: normalizeOptionalText(metadata.author_or_host) ?? null,
    publishedAt: normalizeOptionalDate(metadata.published_at, errors),
    topicTags: normalizeTopicTags(metadata.topic_tags),
    relevanceScore: normalizeRelevanceScore(metadata.relevance_score, errors),
    transcriptUrl: normalizeOptionalUrl(metadata.transcript_url, "transcript_url", errors),
    videoAudioUrl: normalizeOptionalUrl(metadata.video_audio_url, "video_audio_url", errors)
  };
}

function normalizeOptionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeOptionalUrl(value: unknown, fieldName: string, errors: string[]): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    errors.push(`${fieldName} must be a string URL`);
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  try {
    return new URL(trimmed).toString();
  } catch {
    errors.push(`${fieldName} must be a valid URL`);
    return null;
  }
}

function normalizeOptionalDate(value: unknown, errors: string[]): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    errors.push("published_at must be a string date");
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    errors.push("published_at must be a valid date");
    return null;
  }

  return trimmed;
}

function normalizeTopicTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((tag): tag is string => typeof tag === "string")
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(/[;,]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  return [];
}

function normalizeRelevanceScore(value: unknown, errors: string[]): number | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const score = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    errors.push("relevance_score must be an integer from 1 to 10");
    return null;
  }

  return score;
}

export function parseYoutubeFilename(fileName: string): { title: string; videoId: string; youtubeUrl: string } | null {
  const withoutExtension = fileName.replace(/\.[^.]+$/, "");
  const separatorIndex = withoutExtension.lastIndexOf("__");

  if (separatorIndex === -1) {
    return null;
  }

  const rawTitle = withoutExtension.slice(0, separatorIndex).replace(/[_\s-]*youtube$/i, "");
  const videoId = withoutExtension.slice(separatorIndex + 2).trim();

  if (!/^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
    return null;
  }

  return {
    title: deriveTitleFromFilename(rawTitle),
    videoId,
    youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`
  };
}

function titleCaseWord(word: string): string {
  const first = word[0];
  if (!first) {
    return word;
  }

  if (!/[a-z]/.test(word)) {
    return word;
  }

  if (/^[a-z]+(?:'[a-z]+)?$/u.test(word)) {
    return `${first.toUpperCase()}${word.slice(1).toLowerCase()}`;
  }

  return `${first.toUpperCase()}${word.slice(1)}`;
}

function isFileNotFoundError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}

function formatTextImportError(filePath: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${filePath}: ${message}`;
}

function makeTitleDedupeKey(personaId: string, title: string, sourceType: string): string {
  return `${personaId.trim().toLowerCase()}::${title.trim().toLowerCase()}::${sourceType.trim().toLowerCase()}`;
}
