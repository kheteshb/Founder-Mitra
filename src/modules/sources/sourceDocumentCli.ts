import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import { SOURCE_CONTENT_TYPES, type SourceContentType } from "./sourceDocumentTypes";
import { formatSourceDocumentReport, SourceDocumentService } from "./sourceDocumentService";

interface CliOptions {
  sourceId?: string;
  filePath?: string;
  contentType?: SourceContentType;
  embed: boolean;
  dryRun: boolean;
  targetWords?: number;
  overlapWords?: number;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const validationErrors = validateCliOptions(options);

  if (validationErrors.length > 0) {
    printUsage();
    console.error(validationErrors.join("\n"));
    process.exitCode = 1;
    return;
  }

  const sourceId = options.sourceId;
  const filePath = options.filePath;
  const contentType = options.contentType;

  if (!sourceId || !filePath || !contentType) {
    throw new Error("Missing required document import arguments.");
  }

  if (options.dryRun) {
    const service = new SourceDocumentService();
    const result = await service.addSourceDocument({
      sourceId,
      filePath,
      contentType,
      dryRun: true,
      targetWords: options.targetWords,
      overlapWords: options.overlapWords
    });
    console.log(formatSourceDocumentReport(result.report));
    return;
  }

  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const service = new SourceDocumentService({ db: pool });
    const result = await service.addSourceDocument({
      sourceId,
      filePath,
      contentType,
      embed: options.embed,
      targetWords: options.targetWords,
      overlapWords: options.overlapWords
    });
    console.log(formatSourceDocumentReport(result.report));
  } finally {
    await pool.end();
  }
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    embed: false,
    dryRun: false
  };

  for (const arg of args) {
    if (arg === "--embed") {
      options.embed = true;
      continue;
    }

    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--source-id") {
      options.sourceId = value;
      continue;
    }

    if (key === "--file") {
      options.filePath = value;
      continue;
    }

    if (key === "--type") {
      options.contentType = value as SourceContentType;
      continue;
    }

    if (key === "--target-words") {
      options.targetWords = parsePositiveInteger(value, "target-words");
      continue;
    }

    if (key === "--overlap-words") {
      options.overlapWords = parseNonNegativeInteger(value, "overlap-words");
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

function validateCliOptions(options: CliOptions): string[] {
  const errors: string[] = [];

  if (!options.sourceId) {
    errors.push("--source-id is required.");
  }

  if (!options.filePath) {
    errors.push("--file is required.");
  }

  if (!options.contentType) {
    errors.push("--type is required.");
  } else if (!SOURCE_CONTENT_TYPES.includes(options.contentType)) {
    errors.push(`--type must be one of ${SOURCE_CONTENT_TYPES.join(", ")}.`);
  }

  return errors;
}

function printUsage(): void {
  console.log("Usage: npm run add:document -- --source-id=<uuid> --file=<path> --type=<content_type>");
  console.log("Optional flags: --embed --dry-run --target-words=1000 --overlap-words=100");
}

function parsePositiveInteger(value: string, name: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`--${name} must be a positive integer.`);
  }

  return parsed;
}

function parseNonNegativeInteger(value: string, name: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`--${name} must be a non-negative integer.`);
  }

  return parsed;
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
