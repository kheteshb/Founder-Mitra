import { createDatabasePool } from "../../db/client";
import { createSource, getSourceByUrl, updateSource } from "../../db/repositories/sources";
import type { Queryable } from "../../db/repositories/types";
import { parseSourceImportFile } from "./sourceImportParser";
import type {
  SourceImportOptions,
  SourceImportReport,
  SourceImportRepository,
  ValidSourceImportRow
} from "./sourceImportTypes";
import { validateSourceImportRows } from "./sourceImportValidator";

const defaultRepository: SourceImportRepository = {
  getSourceByUrl,
  createSource,
  updateSource
};

export async function importSourcesFromFile(options: SourceImportOptions): Promise<SourceImportReport> {
  const parsed = await parseSourceImportFile(options.filePath);
  const validation = validateSourceImportRows(parsed.rows);
  const report: SourceImportReport = {
    filePath: parsed.filePath,
    inputType: parsed.inputType,
    totalRows: parsed.rows.length,
    validRows: validation.validRows.length,
    inserted: 0,
    updated: 0,
    skippedDuplicates: [],
    invalidRows: validation.invalidRows,
    errors: []
  };

  const seenUrls = new Set<string>();
  const repository = options.repository ?? defaultRepository;

  if (options.dryRun) {
    collectInFileDuplicates(validation.validRows, seenUrls, report);
    return report;
  }

  if (!options.db) {
    throw new Error("Database connection is required unless --dry-run is used.");
  }

  for (const row of validation.validRows) {
    if (seenUrls.has(row.url)) {
      report.skippedDuplicates.push({
        rowNumber: row.rowNumber,
        title: row.title,
        url: row.url,
        reason: "duplicate_in_file"
      });
      continue;
    }

    seenUrls.add(row.url);

    try {
      const existing = await repository.getSourceByUrl(options.db, row.url);

      if (existing) {
        if (options.updateExisting) {
          await repository.updateSource(options.db, existing.id, row.sourceInput);
          report.updated += 1;
        } else {
          report.skippedDuplicates.push({
            rowNumber: row.rowNumber,
            title: row.title,
            url: row.url,
            existingSourceId: existing.id,
            reason: "duplicate_in_database"
          });
        }
        continue;
      }

      await repository.createSource(options.db, row.sourceInput);
      report.inserted += 1;
    } catch (error) {
      report.errors.push(formatRowError(row, error));
    }
  }

  return report;
}

export async function importSourcesWithDatabaseUrl(
  filePath: string,
  databaseUrl: string,
  options: Omit<SourceImportOptions, "filePath" | "db"> = {}
): Promise<SourceImportReport> {
  const pool = createDatabasePool(databaseUrl);

  try {
    return await importSourcesFromFile({
      ...options,
      filePath,
      db: pool
    });
  } finally {
    await pool.end();
  }
}

function collectInFileDuplicates(
  rows: ValidSourceImportRow[],
  seenUrls: Set<string>,
  report: SourceImportReport
): void {
  for (const row of rows) {
    if (seenUrls.has(row.url)) {
      report.skippedDuplicates.push({
        rowNumber: row.rowNumber,
        title: row.title,
        url: row.url,
        reason: "duplicate_in_file"
      });
      continue;
    }

    seenUrls.add(row.url);
  }
}

function formatRowError(row: ValidSourceImportRow, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `row ${row.rowNumber} (${row.title}, ${row.url}): ${message}`;
}

export function formatSourceImportReport(report: SourceImportReport): string {
  const lines = [
    "Source import report",
    `File: ${report.filePath}`,
    `Input type: ${report.inputType}`,
    `Total rows: ${report.totalRows}`,
    `Valid rows: ${report.validRows}`,
    `Inserted: ${report.inserted}`,
    `Updated: ${report.updated}`,
    `Skipped duplicates: ${report.skippedDuplicates.length}`,
    `Invalid rows: ${report.invalidRows.length}`,
    `Errors: ${report.errors.length}`
  ];

  if (report.skippedDuplicates.length > 0) {
    lines.push("", "Skipped duplicates:");

    for (const duplicate of report.skippedDuplicates) {
      lines.push(
        `- Row ${duplicate.rowNumber}: ${duplicate.title} (${duplicate.url}) - ${duplicate.reason}`
      );
    }
  }

  if (report.invalidRows.length > 0) {
    lines.push("", "Invalid rows:");

    for (const invalid of report.invalidRows) {
      const label = [invalid.title, invalid.url].filter(Boolean).join(" | ") || "untitled";
      lines.push(`- Row ${invalid.rowNumber}: ${label} - ${invalid.errors.join("; ")}`);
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
