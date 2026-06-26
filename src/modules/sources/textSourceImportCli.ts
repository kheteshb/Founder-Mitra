import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import { formatTextSourceImportReport, importTextSourcesFromFolder } from "./textSourceImportService";

interface CliOptions {
  folderPath?: string;
  personaId: string;
  sourceType: string;
  primaryOrSecondary: string;
  includeInCorpus: string;
  dryRun: boolean;
  updateExisting: boolean;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (!options.folderPath) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const report = await importTextSourcesFromFolder({
      folderPath: options.folderPath,
      personaId: options.personaId,
      sourceType: options.sourceType,
      primaryOrSecondary: options.primaryOrSecondary,
      includeInCorpus: options.includeInCorpus,
      dryRun: options.dryRun,
      updateExisting: options.updateExisting,
      db: pool
    });
    console.log(formatTextSourceImportReport(report));
  } finally {
    await pool.end();
  }
}

export function parseTextSourceImportArgs(args: string[]): CliOptions {
  return parseArgs(args);
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    personaId: "sama",
    sourceType: "essay",
    primaryOrSecondary: "primary",
    includeInCorpus: "yes",
    dryRun: false,
    updateExisting: false
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (!arg) {
      continue;
    }

    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--update-existing") {
      options.updateExisting = true;
      continue;
    }

    if (arg === "--persona-id") {
      options.personaId = requireValue(args, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith("--persona-id=")) {
      options.personaId = arg.slice("--persona-id=".length);
      continue;
    }

    if (arg === "--source-type") {
      options.sourceType = requireValue(args, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith("--source-type=")) {
      options.sourceType = arg.slice("--source-type=".length);
      continue;
    }

    if (arg === "--primary-or-secondary") {
      options.primaryOrSecondary = requireValue(args, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith("--primary-or-secondary=")) {
      options.primaryOrSecondary = arg.slice("--primary-or-secondary=".length);
      continue;
    }

    if (arg === "--include-in-corpus") {
      options.includeInCorpus = requireValue(args, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith("--include-in-corpus=")) {
      options.includeInCorpus = arg.slice("--include-in-corpus=".length);
      continue;
    }

    if (arg.startsWith("--")) {
      throw new Error(`Unknown option "${arg}".`);
    }

    if (!options.folderPath) {
      options.folderPath = arg;
      continue;
    }

    throw new Error(`Unexpected argument "${arg}".`);
  }

  if (!options.personaId.trim()) {
    throw new Error("--persona-id cannot be empty.");
  }

  if (!options.sourceType.trim()) {
    throw new Error("--source-type cannot be empty.");
  }

  if (!options.primaryOrSecondary.trim()) {
    throw new Error("--primary-or-secondary cannot be empty.");
  }

  if (!options.includeInCorpus.trim()) {
    throw new Error("--include-in-corpus cannot be empty.");
  }

  options.personaId = options.personaId.trim();
  options.sourceType = options.sourceType.trim();
  options.primaryOrSecondary = options.primaryOrSecondary.trim();
  options.includeInCorpus = options.includeInCorpus.trim();
  return options;
}

function requireValue(args: string[], index: number, optionName: string): string {
  const value = args[index + 1];

  if (!value || value.startsWith("--")) {
    throw new Error(`${optionName} requires a value.`);
  }

  return value;
}

function printUsage(): void {
  console.log("Usage:");
  console.log("  npm run import:text-sources -- \"/path/to/Sources\" --persona-id=sama --source-type=essay --primary-or-secondary=primary --include-in-corpus=yes [--dry-run]");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
