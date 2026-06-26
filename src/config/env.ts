import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { ConfigurationError } from "../core/errors";
import type { ExternalService, RuntimeEnvironment } from "../core/types";

export interface AppConfig {
  nodeEnv: RuntimeEnvironment;
  port: number;
  modelProvider: string;
  modelTimeoutMs: number;
  databaseUrl?: string;
  anthropicApiKey?: string;
  anthropicModel?: string;
  anthropicStructuredModel?: string;
  anthropicMaxTokens: number;
  openaiApiKey?: string;
  openaiModel?: string;
  openaiStructuredModel?: string;
  openaiEmbeddingModel?: string;
  deepseekApiKey?: string;
  deepseekModel?: string;
  deepseekStructuredModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  geminiEmbeddingModel?: string;
}

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv;
  envFilePath?: string;
  loadEnvFile?: boolean;
  requireServices?: ExternalService[];
}

const DEFAULT_PORT = 3000;
const DEFAULT_MODEL_PROVIDER = "anthropic";
const DEFAULT_MODEL_TIMEOUT_MS = 60_000;

const SERVICE_REQUIREMENTS: Record<ExternalService, Array<keyof AppConfig>> = {
  anthropic: ["anthropicApiKey"],
  database: ["databaseUrl"],
  openai: ["openaiApiKey"],
  deepseek: ["deepseekApiKey"],
  gemini: ["geminiApiKey", "geminiModel", "geminiEmbeddingModel"]
};

export function loadConfig(options: LoadConfigOptions = {}): AppConfig {
  const shell = options.env ?? process.env;
  const env = { ...shell };

  if (options.loadEnvFile ?? true) {
    const cwd = process.cwd();
    const explicitPath = options.envFilePath;
    loadEnvFile(explicitPath ?? resolve(cwd, ".env"), env);
    if (explicitPath === undefined) {
      mergeEnvLocalFile(resolve(cwd, ".env.local"), env, shell);
    }
  }

  const config: AppConfig = {
    nodeEnv: parseNodeEnv(env.NODE_ENV),
    port: parsePort(env.PORT),
    modelProvider: blankToUndefined(env.MODEL_PROVIDER) ?? DEFAULT_MODEL_PROVIDER,
    modelTimeoutMs: parsePositiveInteger(env.MODEL_TIMEOUT_MS, "MODEL_TIMEOUT_MS", DEFAULT_MODEL_TIMEOUT_MS),
    databaseUrl: blankToUndefined(env.DATABASE_URL),
    anthropicApiKey: blankToUndefined(env.ANTHROPIC_API_KEY),
    anthropicModel: blankToUndefined(env.ANTHROPIC_MODEL) ?? "claude-sonnet-4-6",
    anthropicStructuredModel: blankToUndefined(env.ANTHROPIC_STRUCTURED_MODEL) ?? blankToUndefined(env.ANTHROPIC_MODEL) ?? "claude-sonnet-4-6",
    anthropicMaxTokens: parsePositiveInteger(env.ANTHROPIC_MAX_TOKENS, "ANTHROPIC_MAX_TOKENS", 1200),
    openaiApiKey: blankToUndefined(env.OPENAI_API_KEY),
    openaiModel: blankToUndefined(env.OPENAI_MODEL) ?? "gpt-5",
    openaiStructuredModel: blankToUndefined(env.OPENAI_STRUCTURED_MODEL) ?? blankToUndefined(env.OPENAI_MODEL) ?? "gpt-5",
    openaiEmbeddingModel: blankToUndefined(env.OPENAI_EMBEDDING_MODEL) ?? "text-embedding-3-large",
    deepseekApiKey: blankToUndefined(env.DEEPSEEK_API_KEY),
    deepseekModel: blankToUndefined(env.DEEPSEEK_MODEL) ?? "deepseek-chat",
    deepseekStructuredModel: blankToUndefined(env.DEEPSEEK_STRUCTURED_MODEL) ?? blankToUndefined(env.DEEPSEEK_MODEL) ?? "deepseek-chat",
    geminiApiKey: blankToUndefined(env.GEMINI_API_KEY),
    geminiModel: blankToUndefined(env.GEMINI_MODEL),
    geminiEmbeddingModel: blankToUndefined(env.GEMINI_EMBEDDING_MODEL)
  };

  validateRequiredServices(config, options.requireServices ?? []);

  return config;
}

export function loadEnvFile(filePath: string, target: NodeJS.ProcessEnv): boolean {
  if (!existsSync(filePath)) {
    return false;
  }

  const contents = readFileSync(filePath, "utf8");
  const parsed = parseEnvFile(contents);

  for (const [key, value] of Object.entries(parsed)) {
    if (target[key] === undefined) {
      target[key] = value;
    }
  }

  return true;
}

function mergeEnvLocalFile(filePath: string, target: NodeJS.ProcessEnv, shell: NodeJS.ProcessEnv): boolean {
  if (!existsSync(filePath)) {
    return false;
  }

  const parsed = parseEnvFile(readFileSync(filePath, "utf8"));
  const shellLocked = new Set(
    Object.keys(shell).filter((key) => blankToUndefined(shell[key]) !== undefined)
  );

  for (const [key, value] of Object.entries(parsed)) {
    if (!shellLocked.has(key)) {
      target[key] = value;
    }
  }

  return true;
}

export function parseEnvFile(contents: string): Record<string, string> {
  const parsed: Record<string, string> = {};

  for (const rawLine of contents.split(/\r?\n/u)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      continue;
    }

    const normalizedLine = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separatorIndex = normalizedLine.indexOf("=");

    if (separatorIndex <= 0) {
      continue;
    }

    const key = normalizedLine.slice(0, separatorIndex).trim();
    const rawValue = normalizedLine.slice(separatorIndex + 1).trim();
    parsed[key] = stripOptionalQuotes(rawValue);
  }

  return parsed;
}

function validateRequiredServices(config: AppConfig, services: ExternalService[]): void {
  const missing = new Set<string>();

  for (const service of services) {
    for (const key of SERVICE_REQUIREMENTS[service]) {
      if (!config[key]) {
        missing.add(configKeyToEnvName(key));
      }
    }
  }

  if (missing.size > 0) {
    throw new ConfigurationError(`Missing required environment variables: ${Array.from(missing).join(", ")}`);
  }
}

function parseNodeEnv(value: string | undefined): RuntimeEnvironment {
  if (value === "production" || value === "test" || value === "development") {
    return value;
  }

  return "development";
}

function parsePort(value: string | undefined): number {
  return parsePositiveInteger(value, "PORT", DEFAULT_PORT, 65_535);
}

function parsePositiveInteger(
  value: string | undefined,
  envName: string,
  defaultValue: number,
  maxValue?: number
): number {
  if (!value) {
    return defaultValue;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1 || (maxValue !== undefined && parsed > maxValue)) {
    const maxMessage = maxValue === undefined ? "" : ` and ${maxValue}`;
    throw new ConfigurationError(`${envName} must be an integer between 1${maxMessage}.`);
  }

  return parsed;
}

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function stripOptionalQuotes(value: string): string {
  if (
    (value.startsWith("\"") && value.endsWith("\"")) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function configKeyToEnvName(key: keyof AppConfig): string {
  const envNames: Record<keyof AppConfig, string> = {
    nodeEnv: "NODE_ENV",
    port: "PORT",
    modelProvider: "MODEL_PROVIDER",
    modelTimeoutMs: "MODEL_TIMEOUT_MS",
    databaseUrl: "DATABASE_URL",
    anthropicApiKey: "ANTHROPIC_API_KEY",
    anthropicModel: "ANTHROPIC_MODEL",
    anthropicStructuredModel: "ANTHROPIC_STRUCTURED_MODEL",
    anthropicMaxTokens: "ANTHROPIC_MAX_TOKENS",
    openaiApiKey: "OPENAI_API_KEY",
    openaiModel: "OPENAI_MODEL",
    openaiStructuredModel: "OPENAI_STRUCTURED_MODEL",
    openaiEmbeddingModel: "OPENAI_EMBEDDING_MODEL",
    deepseekApiKey: "DEEPSEEK_API_KEY",
    deepseekModel: "DEEPSEEK_MODEL",
    deepseekStructuredModel: "DEEPSEEK_STRUCTURED_MODEL",
    geminiApiKey: "GEMINI_API_KEY",
    geminiModel: "GEMINI_MODEL",
    geminiEmbeddingModel: "GEMINI_EMBEDDING_MODEL"
  };

  return envNames[key];
}
