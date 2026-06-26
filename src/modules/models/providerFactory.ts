import { loadConfig } from "../../config/env";
import { ConfigurationError } from "../../core/errors";
import { AnthropicProvider } from "./providers/anthropicProvider";
import { DeepSeekProvider } from "./providers/deepseekProvider";
import { GeminiProvider } from "./providers/geminiProvider";
import { OpenAIProvider } from "./providers/openaiProvider";
import type { ModelProvider } from "./types";

export interface CreateModelProviderOptions {
  provider?: string;
  env?: NodeJS.ProcessEnv;
  loadEnvFile?: boolean;
}

export function createModelProvider(options: CreateModelProviderOptions = {}): ModelProvider {
  const config = loadConfig({
    env: options.env,
    loadEnvFile: options.loadEnvFile
  });
  const providerName = (options.provider ?? config.modelProvider).toLowerCase();

  if (providerName === "anthropic") {
    return new AnthropicProvider({
      apiKey: config.anthropicApiKey,
      defaultModel: config.anthropicModel,
      defaultStructuredModel: config.anthropicStructuredModel,
      defaultMaxTokens: config.anthropicMaxTokens,
      timeoutMs: config.modelTimeoutMs
    });
  }

  if (providerName === "openai") {
    return new OpenAIProvider({
      apiKey: config.openaiApiKey,
      defaultModel: config.openaiModel,
      defaultStructuredModel: config.openaiStructuredModel,
      defaultEmbeddingModel: config.openaiEmbeddingModel,
      timeoutMs: config.modelTimeoutMs
    });
  }

  if (providerName === "deepseek") {
    return new DeepSeekProvider({
      apiKey: config.deepseekApiKey,
      defaultModel: config.deepseekModel,
      defaultStructuredModel: config.deepseekStructuredModel,
      timeoutMs: config.modelTimeoutMs
    });
  }

  if (providerName === "gemini") {
    return new GeminiProvider({
      apiKey: config.geminiApiKey,
      defaultModel: config.geminiModel,
      defaultEmbeddingModel: config.geminiEmbeddingModel,
      timeoutMs: config.modelTimeoutMs
    });
  }

  throw new ConfigurationError(`Unsupported MODEL_PROVIDER "${providerName}".`);
}
