import { promises as fs } from "node:fs";
import { basename, extname, resolve } from "node:path";

import {
  listLocalTextSources,
  updateSource,
  type Source
} from "../../db/repositories/sources";
import type { JsonObject } from "../../db/repositories/types";
import {
  deriveTitleFromFilename,
  findTextFiles,
  hashText
} from "./textSourceImportService";
import type {
  SourceMainTextBackfillOptions,
  SourceMainTextBackfillReport,
  SourceMainTextBackfillRepository
} from "./sourceMainTextBackfillTypes";

const defaultRepository: SourceMainTextBackfillRepository = {
  listLocalTextSources,
  updateSource
};

interface IndexedTextFile {
  filePath: string;
  title: string;
  content: string;
  contentHash: string;
  sizeBytes: number;
}

export async function backfillSourceMainText(
  options: SourceMainTextBackfillOptions
): Promise<SourceMainTextBackfillReport> {
  if (!options.db) {
    throw new Error("Database connection is required for source main_text backfill.");
  }

  const folderPath = resolve(options.folderPath);
  const repository = options.repository ?? defaultRepository;
  const [sources, indexedFiles] = await Promise.all([
    repository.listLocalTextSources(options.db),
    indexTextFiles(folderPath)
  ]);
  const report: SourceMainTextBackfillReport = {
    folderPath,
    dryRun: Boolean(options.dryRun),
    totalLocalTxtSources: sources.length,
    txtFilesFoundInFolder: indexedFiles.length,
    filesFound: 0,
    filesMissing: 0,
    rowsNeedingUpdate: 0,
    rowsAlreadyCorrect: 0,
    rowsUpdated: 0,
    rowsSkipped: 0,
    errors: [],
    updatedRows: [],
    missingFiles: []
  };

  const fileIndex = buildFileIndex(indexedFiles);

  for (const source of sources) {
    const match = await findFileForSource(source, fileIndex);

    if (!match) {
      report.filesMissing += 1;
      report.rowsSkipped += 1;
      report.missingFiles.push({
        id: source.id,
        title: source.title,
        originalFilePath: getOriginalFilePath(source),
        reason: "source file not found"
      });
      continue;
    }

    report.filesFound += 1;

    if (source.mainText === match.content) {
      report.rowsAlreadyCorrect += 1;
      continue;
    }

    report.rowsNeedingUpdate += 1;
    const updateInfo = {
      id: source.id,
      title: source.title,
      filePath: match.filePath,
      oldMainTextLength: source.mainText?.length ?? 0,
      newMainTextLength: match.content.length,
      dryRun: Boolean(options.dryRun)
    };
    report.updatedRows.push(updateInfo);

    if (options.dryRun) {
      continue;
    }

    try {
      const nextMetadata: JsonObject = {
        ...source.rawMetadataJson,
        original_file_path: match.filePath,
        file_name: basename(match.filePath),
        file_size_bytes: match.sizeBytes,
        imported_from: "local_txt",
        content_hash: match.contentHash,
        main_text_backfilled_at: new Date().toISOString()
      };

      await repository.updateSource(options.db, source.id, {
        mainText: match.content,
        rawMetadataJson: nextMetadata
      });
      report.rowsUpdated += 1;
    } catch (error) {
      report.errors.push(`${source.title} (${source.id}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return report;
}

export function formatSourceMainTextBackfillReport(report: SourceMainTextBackfillReport): string {
  const lines = [
    "Source main_text backfill report",
    `Folder: ${report.folderPath}`,
    `Dry run: ${report.dryRun ? "yes" : "no"}`,
    `Total local_txt sources: ${report.totalLocalTxtSources}`,
    `Txt files found in folder: ${report.txtFilesFoundInFolder}`,
    `Files found: ${report.filesFound}`,
    `Files missing: ${report.filesMissing}`,
    `Rows needing update: ${report.rowsNeedingUpdate}`,
    `Rows already correct: ${report.rowsAlreadyCorrect}`,
    `Rows updated: ${report.rowsUpdated}`,
    `Rows skipped: ${report.rowsSkipped}`,
    `Errors: ${report.errors.length}`
  ];

  if (report.updatedRows.length > 0) {
    lines.push("", report.dryRun ? "Would update:" : "Updated rows:");
    for (const row of report.updatedRows) {
      lines.push(`- ${row.title}: ${row.oldMainTextLength} -> ${row.newMainTextLength} chars (${row.filePath})`);
    }
  }

  if (report.missingFiles.length > 0) {
    lines.push("", "Missing files:");
    for (const missing of report.missingFiles) {
      lines.push(`- ${missing.title}: ${missing.originalFilePath ?? "no original_file_path"} - ${missing.reason}`);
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

async function indexTextFiles(folderPath: string): Promise<IndexedTextFile[]> {
  const files = await findTextFiles(folderPath);
  const indexed: IndexedTextFile[] = [];

  for (const filePath of files) {
    const [content, stat] = await Promise.all([
      fs.readFile(filePath, "utf8"),
      fs.stat(filePath)
    ]);
    indexed.push({
      filePath,
      title: deriveTitleFromFilename(basename(filePath)),
      content,
      contentHash: hashText(content),
      sizeBytes: stat.size
    });
  }

  return indexed;
}

function buildFileIndex(files: IndexedTextFile[]): {
  byPath: Map<string, IndexedTextFile>;
  byTitle: Map<string, IndexedTextFile>;
  byHash: Map<string, IndexedTextFile>;
} {
  const byPath = new Map<string, IndexedTextFile>();
  const byTitle = new Map<string, IndexedTextFile>();
  const byHash = new Map<string, IndexedTextFile>();

  for (const file of files) {
    byPath.set(resolve(file.filePath), file);
    byTitle.set(makeTitleKey(file.title), file);
    byHash.set(file.contentHash, file);
  }

  return { byPath, byTitle, byHash };
}

async function findFileForSource(
  source: Source,
  fileIndex: ReturnType<typeof buildFileIndex>
): Promise<IndexedTextFile | null> {
  const originalFilePath = getOriginalFilePath(source);

  if (originalFilePath) {
    const byPath = fileIndex.byPath.get(resolve(originalFilePath));
    if (byPath) {
      return byPath;
    }

    try {
      const [content, stat] = await Promise.all([
        fs.readFile(originalFilePath, "utf8"),
        fs.stat(originalFilePath)
      ]);
      return {
        filePath: originalFilePath,
        title: deriveTitleFromFilename(basename(originalFilePath)),
        content,
        contentHash: hashText(content),
        sizeBytes: stat.size
      };
    } catch {
      // Fallback matching below covers moved files inside the supplied folder.
    }
  }

  const contentHash = getContentHash(source);
  if (contentHash) {
    const byHash = fileIndex.byHash.get(contentHash);
    if (byHash) {
      return byHash;
    }
  }

  return fileIndex.byTitle.get(makeTitleKey(source.title)) ?? null;
}

function getOriginalFilePath(source: Source): string | null {
  const value = source.rawMetadataJson.original_file_path;
  return typeof value === "string" && value.trim() ? value : null;
}

function getContentHash(source: Source): string | null {
  const value = source.rawMetadataJson.content_hash;
  return typeof value === "string" && value.trim() ? value : null;
}

function makeTitleKey(title: string): string {
  return `${title.trim().toLowerCase()}::${extname(title).toLowerCase()}`;
}
