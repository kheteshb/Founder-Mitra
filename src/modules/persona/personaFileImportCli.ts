import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import {
  formatPersonaMarkdownImportReport,
  importPersonaMarkdownFiles
} from "./personaFileImportService";

interface CliOptions {
  folderPath?: string;
  personaId: string;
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
    const report = await importPersonaMarkdownFiles({
      folderPath: options.folderPath,
      personaId: options.personaId,
      dryRun: options.dryRun,
      updateExisting: options.updateExisting,
      db: pool
    });
    console.log(formatPersonaMarkdownImportReport(report));
  } finally {
    await pool.end();
  }
}

export function parsePersonaFileImportArgs(args: string[]): CliOptions {
  return parseArgs(args);
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {
    personaId: "sama",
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

  options.personaId = options.personaId.trim();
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
  console.log("  npm run import:persona-files -- \"/path/to/sam_altman_persona_files\" --persona-id=sama [--dry-run] [--update-existing]");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
