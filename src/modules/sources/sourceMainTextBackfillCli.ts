import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import {
  backfillSourceMainText,
  formatSourceMainTextBackfillReport
} from "./sourceMainTextBackfillService";

interface CliOptions {
  folderPath?: string;
  dryRun: boolean;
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
    const report = await backfillSourceMainText({
      folderPath: options.folderPath,
      dryRun: options.dryRun,
      db: pool
    });
    console.log(formatSourceMainTextBackfillReport(report));
  } finally {
    await pool.end();
  }
}

export function parseSourceMainTextBackfillArgs(args: string[]): CliOptions {
  return parseArgs(args);
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    dryRun: false
  };

  for (const arg of args) {
    if (arg === "--dry-run") {
      options.dryRun = true;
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

  return options;
}

function printUsage(): void {
  console.log("Usage:");
  console.log("  npm run backfill:source-main-text -- \"/path/to/Sources\" [--dry-run]");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
