import { loadConfig } from "../../config/env";
import { createDatabasePool } from "../../db/client";
import { PERSONA_CATEGORY_SLUGS } from "./personaCategories";
import { formatPersonaGenerationReport, PersonaGenerationService } from "./personaGenerationService";

export interface PersonaGenerationCliOptions {
  category?: string;
  all: boolean;
  dryRun: boolean;
  overwrite: boolean;
  maxChunks?: number;
}

async function main(): Promise<void> {
  const options = parsePersonaGenerationCliArgs(process.argv.slice(2));
  const validationErrors = validatePersonaGenerationCliOptions(options);

  if (validationErrors.length > 0) {
    printUsage();
    console.error(validationErrors.join("\n"));
    process.exitCode = 1;
    return;
  }

  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);
  const service = new PersonaGenerationService({ db: pool });

  try {
    const categories = getPersonaGenerationCliCategories(options);
    const failures: string[] = [];

    for (const category of categories) {
      try {
        const report = await service.generatePersonaFile(category, {
          dryRun: options.dryRun,
          overwrite: options.overwrite,
          maxChunks: options.maxChunks
        });
        console.log(formatPersonaGenerationReport(report));
        console.log("");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`${category}: ${message}`);
        console.error(`Failed ${category}: ${message}`);
      }
    }

    if (failures.length > 0) {
      console.error("Persona generation failures:");

      for (const failure of failures) {
        console.error(`- ${failure}`);
      }

      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

export function parsePersonaGenerationCliArgs(args: string[]): PersonaGenerationCliOptions {
  const options: PersonaGenerationCliOptions = {
    all: false,
    dryRun: false,
    overwrite: false
  };

  for (const arg of args) {
    if (arg === "--all") {
      options.all = true;
      continue;
    }

    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (arg === "--overwrite") {
      options.overwrite = true;
      continue;
    }

    const [key, value] = arg.split("=", 2);

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(`Unexpected argument "${arg}".`);
    }

    if (key === "--category") {
      options.category = value;
      continue;
    }

    if (key === "--max-chunks") {
      options.maxChunks = parsePositiveInteger(value, "max-chunks");
      continue;
    }

    throw new Error(`Unknown argument "${key}".`);
  }

  return options;
}

export function validatePersonaGenerationCliOptions(options: PersonaGenerationCliOptions): string[] {
  const errors: string[] = [];

  if (!options.all && !options.category) {
    errors.push("--category is required unless --all is used.");
  }

  if (options.all && options.category) {
    errors.push("Use either --all or --category, not both.");
  }

  return errors;
}

function printUsage(): void {
  console.log("Usage: npm run generate:persona -- --category=sama_ambition [--dry-run] [--overwrite]");
  console.log("       npm run generate:persona -- --all [--dry-run] [--overwrite]");
  console.log("Optional: --max-chunks=24");
}

export function getPersonaGenerationCliCategories(options: PersonaGenerationCliOptions): string[] {
  return options.all ? [...PERSONA_CATEGORY_SLUGS] : [options.category as string];
}

function parsePositiveInteger(value: string, name: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`--${name} must be a positive integer.`);
  }

  return parsed;
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
