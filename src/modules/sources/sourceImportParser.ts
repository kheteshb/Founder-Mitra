import { readFile } from "node:fs/promises";
import { extname } from "node:path";

import type { ParsedSourceImportFile, ParsedSourceImportRow, SourceImportInputType } from "./sourceImportTypes";

export async function parseSourceImportFile(filePath: string): Promise<ParsedSourceImportFile> {
  const inputType = detectSourceImportInputType(filePath);
  const contents = await readFile(filePath, "utf8");
  const rows = inputType === "json" ? parseJsonSourceImport(contents) : parseCsvSourceImport(contents);

  return {
    filePath,
    inputType,
    rows
  };
}

export function detectSourceImportInputType(filePath: string): SourceImportInputType {
  const extension = extname(filePath).toLowerCase();

  if (extension === ".json") {
    return "json";
  }

  if (extension === ".csv") {
    return "csv";
  }

  throw new Error(`Unsupported source import file type "${extension}". Use .json or .csv.`);
}

export function parseJsonSourceImport(contents: string): ParsedSourceImportRow[] {
  const parsed = JSON.parse(contents) as unknown;
  const rows = getJsonRows(parsed);

  return rows.map((raw, index) => ({
    rowNumber: index + 1,
    raw
  }));
}

export function parseCsvSourceImport(contents: string): ParsedSourceImportRow[] {
  const records = parseCsvRecords(contents).filter((record) => record.some((value) => value.trim() !== ""));

  if (records.length === 0) {
    return [];
  }

  const headers = records[0]?.map((header, index) => {
    const normalized = index === 0 ? header.replace(/^\uFEFF/u, "") : header;
    return normalized.trim();
  }) ?? [];

  if (headers.length === 0 || headers.every((header) => header === "")) {
    throw new Error("CSV source import requires a header row.");
  }

  return records.slice(1).map((record, index) => {
    const raw: Record<string, string> = {};

    for (const [columnIndex, header] of headers.entries()) {
      if (!header) {
        continue;
      }

      raw[header] = record[columnIndex]?.trim() ?? "";
    }

    return {
      rowNumber: index + 2,
      raw
    };
  });
}

function getJsonRows(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (isRecord(parsed)) {
    if (Array.isArray(parsed.sources)) {
      return parsed.sources;
    }

    if (Array.isArray(parsed.data)) {
      return parsed.data;
    }
  }

  throw new Error("JSON source import must be an array, an object with a sources array, or an object with a data array.");
}

function parseCsvRecords(contents: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < contents.length; index += 1) {
    const char = contents[index];
    const nextChar = contents[index + 1];

    if (char === "\"") {
      if (inQuotes && nextChar === "\"") {
        field += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      record.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      record.push(field);
      records.push(record);
      record = [];
      field = "";

      if (char === "\r" && nextChar === "\n") {
        index += 1;
      }
      continue;
    }

    field += char;
  }

  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  return records;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
