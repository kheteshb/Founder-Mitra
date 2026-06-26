import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import { formatSourceImportReport, importSourcesFromFile } from "./sourceImportService";

interface CliOptions {
  filePath?: string;
  dryRun: boolean;
  updateExisting: boolean;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (!options.filePath) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  if (options.dryRun) {
    const report = await importSourcesFromFile({
      filePath: options.filePath,
      dryRun: true,
      updateExisting: options.updateExisting
    });
    console.log(formatSourceImportReport(report));
    return;
  }

  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    const report = await importSourcesFromFile({
      filePath: options.filePath,
      db: pool,
      updateExisting: options.updateExisting
    });
    console.log(formatSourceImportReport(report));
  } finally {
    await pool.end();
  }
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    dryRun: false,
    updateExisting: false
  };

  for (const arg of args) {
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--update-existing") {
      options.updateExisting = true;
      continue;
    }

    if (!options.filePath) {
      options.filePath = arg;
      continue;
    }

    throw new Error(`Unexpected argument "${arg}".`);
  }

  return options;
}

function printUsage(): void {
  console.log("Usage: npm run import:sources -- path/to/sources.json [--dry-run] [--update-existing]");
  console.log("       npm run import:sources -- path/to/sources.csv [--dry-run] [--update-existing]");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
