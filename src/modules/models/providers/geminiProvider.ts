import { setTimeout as delay } from "node:timers/promises";

import { GoogleGenAI } from "@google/genai";

import {
  EmptyModelResponseError,
  MissingModelApiKeyError,
  ModelProviderError,
  ModelRateLimitError,
  ModelTimeoutError,
  StructuredOutputParseError
} from "../errors";
import type {
  EmbedTextInput,
  EmbedTextOutput,
  GenerateStructuredInput,
  GenerateStructuredOutput,
  GenerateTextInput,
  GenerateTextOutput,
  ModelMessage,
  ModelProvider,
  StreamTextChunk
} from "../types";

interface GeminiPart {
  text: string;
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

interface GeminiGenerateConfig {
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
  abortSignal?: AbortSignal;
}

interface GeminiGenerateParams {
  model: string;
  contents: GeminiContent[];
  config?: GeminiGenerateConfig;
}

interface GeminiEmbedParams {
  model: string;
  contents: string;
  config?: {
    abortSignal?: AbortSignal;
  };
}

interface GeminiGenerateResponse {
  text?: string;
  usageMetadata?: unknown;
}

interface GeminiEmbedResponse {
  embeddings?: Array<{
    values?: number[];
  }>;
}

export interface GeminiApiClient {
  models: {
    generateContent(params: GeminiGenerateParams): Promise<GeminiGenerateResponse>;
    generateContentStream?(params: GeminiGenerateParams): Promise<AsyncIterable<GeminiGenerateResponse>>;
    embedContent(params: GeminiEmbedParams): Promise<GeminiEmbedResponse>;
  };
}

export interface GeminiProviderOptions {
  apiKey?: string;
  defaultModel?: string;
  defaultEmbeddingModel?: string;
  timeoutMs?: number;
  maxRetries?: number;
  clientFactory?: (apiKey: string) => GeminiApiClient;
  sleeper?: (milliseconds: number) => Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const STRUCTURED_OUTPUT_INSTRUCTION =
  "Return JSON only. Do not include markdown, code fences, comments, or explanatory text. The JSON must match the provided schema.";

export class GeminiProvider implements ModelProvider {
  public readonly name = "gemini";

  private readonly apiKey?: string;

  private readonly defaultModel?: string;

  private readonly defaultEmbeddingModel?: string;

  private readonly timeoutMs: number;

  private readonly maxRetries: number;

  private readonly clientFactory: (apiKey: string) => GeminiApiClient;

  private readonly sleeper: (milliseconds: number) => Promise<void>;

  private client?: GeminiApiClient;

  public constructor(options: GeminiProviderOptions = {}) {
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel;
    this.defaultEmbeddingModel = options.defaultEmbeddingModel;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.clientFactory = options.clientFactory ?? createDefaultGeminiClient;
    this.sleeper = options.sleeper ?? ((milliseconds) => delay(milliseconds).then(() => undefined));
  }

  public async generateText(input: GenerateTextInput): Promise<GenerateTextOutput> {
    const model = this.resolveModel(input.model);
    const systemInstruction = collectSystemInstruction(input.systemInstruction, input.messages);
    const response = await this.generateContentWithRetry({
      model,
      contents: mapMessagesToGeminiContents(input.messages),
      config: buildGenerateConfig({
        ...input,
        systemInstruction
      })
    });
    const text = normalizeResponseText(response.text);

    if (!text) {
      throw new EmptyModelResponseError();
    }

    return {
      text,
      raw: response,
      usage: response.usageMetadata
    };
  }

  public async generateStructured<T>(input: GenerateStructuredInput): Promise<GenerateStructuredOutput<T>> {
    const model = this.resolveModel(input.model);
    const systemInstruction = combineSystemInstructions(
      collectSystemInstruction(input.systemInstruction, input.messages),
      STRUCTURED_OUTPUT_INSTRUCTION
    );
    const params: GeminiGenerateParams = {
      model,
      contents: mapMessagesToGeminiContents(input.messages),
      config: buildGenerateConfig(
        {
          ...input,
          systemInstruction
        },
        {
          responseMimeType: "application/json",
          responseSchema: input.schema
        }
      )
    };
    const response = await this.generateContentWithRetry(params);
    const rawText = normalizeResponseText(response.text);

    if (!rawText) {
      throw new EmptyModelResponseError("Model provider returned an empty structured response.");
    }

    try {
      const data = parseStructuredJson<T>(rawText);
      return {
        data,
        rawText,
        raw: response,
        usage: response.usageMetadata
      };
    } catch {
      const retryResponse = await this.generateContentWithRetry({
        ...params,
        contents: [
          ...params.contents,
          {
            role: "user",
            parts: [{
              text: [
                "The previous response was not parseable JSON.",
                "Return valid JSON only. No markdown. No commentary.",
                "The JSON must match this schema:",
                JSON.stringify(input.schema)
              ].join("\n")
            }]
          }
        ],
        config: buildGenerateConfig(
          {
            ...input,
            systemInstruction: combineSystemInstructions(systemInstruction, "This is a retry. Return valid JSON only.")
          },
          {
            responseMimeType: "application/json",
            responseSchema: input.schema
          }
        )
      });
      const retryRawText = normalizeResponseText(retryResponse.text);

      if (!retryRawText) {
        throw new EmptyModelResponseError("Model provider returned an empty structured retry response.");
      }

      try {
        const data = parseStructuredJson<T>(retryRawText);
        return {
          data,
          rawText: retryRawText,
          raw: retryResponse,
          usage: retryResponse.usageMetadata
        };
      } catch (retryError) {
        throw new StructuredOutputParseError(retryRawText, retryError, {
          provider: this.name,
          model,
          component: inferStructuredCaller(input.metadata),
          parseError: retryError instanceof Error ? retryError.message : String(retryError)
        });
      }
    }
  }

  public async embedText(input: EmbedTextInput): Promise<EmbedTextOutput> {
    const model = this.resolveEmbeddingModel(input.model);
    const response = await this.requestWithRetry((signal) =>
      this.getClient().models.embedContent({
        model,
        contents: input.text,
        config: {
          abortSignal: signal
        }
      })
    );
    const embedding = response.embeddings?.[0]?.values;

    if (!embedding || embedding.length === 0) {
      throw new EmptyModelResponseError("Model provider returned no embedding values.");
    }

    return {
      embedding,
      model,
      raw: response
    };
  }

  public async *streamText(input: GenerateTextInput): AsyncIterable<StreamTextChunk> {
    const model = this.resolveModel(input.model);
    const systemInstruction = collectSystemInstruction(input.systemInstruction, input.messages);
    const streamMethod = this.getClient().models.generateContentStream;

    if (!streamMethod) {
      throw new ModelProviderError("Gemini streaming is not available on this client.");
    }

    const stream = await this.requestWithRetry((signal) =>
      streamMethod({
        model,
        contents: mapMessagesToGeminiContents(input.messages),
        config: buildGenerateConfig({
          ...input,
          systemInstruction
        }, {
          abortSignal: signal
        })
      })
    );

    for await (const chunk of stream) {
      const text = normalizeResponseText(chunk.text);

      if (text) {
        yield {
          text,
          raw: chunk
        };
      }
    }
  }

  private async generateContentWithRetry(params: GeminiGenerateParams): Promise<GeminiGenerateResponse> {
    return this.requestWithRetry((signal) =>
      this.getClient().models.generateContent({
        ...params,
        config: {
          ...params.config,
          abortSignal: signal
        }
      })
    );
  }

  private async requestWithRetry<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    let latestError: ModelProviderError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await this.withTimeout(operation);
      } catch (error) {
        const mappedError = mapGeminiError(error);
        latestError = mappedError;

        if (!isRetryableError(mappedError) || attempt === this.maxRetries) {
          throw mappedError;
        }

        await this.sleeper(100 * 2 ** attempt);
      }
    }

    throw latestError ?? new ModelProviderError("Model provider request failed.");
  }

  private async withTimeout<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      return await operation(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ModelTimeoutError();
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private getClient(): GeminiApiClient {
    if (!this.apiKey) {
      throw new MissingModelApiKeyError("Gemini");
    }

    if (!this.client) {
      this.client = this.clientFactory(this.apiKey);
    }

    return this.client;
  }

  private resolveModel(model?: string): string {
    const resolvedModel = model ?? this.defaultModel;

    if (!resolvedModel) {
      throw new ModelProviderError("GEMINI_MODEL is required for text generation unless a per-call model is provided.");
    }

    return resolvedModel;
  }

  private resolveEmbeddingModel(model?: string): string {
    const resolvedModel = model ?? this.defaultEmbeddingModel;

    if (!resolvedModel) {
      throw new ModelProviderError("GEMINI_EMBEDDING_MODEL is required for embeddings unless a per-call model is provided.");
    }

    return resolvedModel;
  }
}

function createDefaultGeminiClient(apiKey: string): GeminiApiClient {
  return new GoogleGenAI({ apiKey }) as unknown as GeminiApiClient;
}

function buildGenerateConfig(
  input: Pick<GenerateTextInput, "systemInstruction" | "temperature" | "maxOutputTokens">,
  overrides: Partial<GeminiGenerateConfig> = {}
): GeminiGenerateConfig {
  return removeUndefined({
    systemInstruction: input.systemInstruction,
    temperature: input.temperature,
    maxOutputTokens: input.maxOutputTokens,
    ...overrides
  });
}

function mapMessagesToGeminiContents(messages: ModelMessage[]): GeminiContent[] {
  const contents = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? ("model" as const) : ("user" as const),
      parts: [{ text: message.content }]
    }));

  if (contents.length === 0) {
    throw new ModelProviderError("At least one user or assistant message is required for Gemini generation.");
  }

  return contents;
}

function combineSystemInstructions(...instructions: Array<string | undefined>): string {
  return instructions.filter((instruction): instruction is string => Boolean(instruction?.trim())).join("\n\n");
}

function collectSystemInstruction(systemInstruction: string | undefined, messages: ModelMessage[]): string | undefined {
  const systemMessages = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content);
  const combined = combineSystemInstructions(systemInstruction, ...systemMessages);

  return combined || undefined;
}

function normalizeResponseText(text: string | undefined): string {
  return text?.trim() ?? "";
}

export function parseStructuredJson<T>(rawText: string): T {
  const candidates = Array.from(new Set([
    rawText,
    stripMarkdownFence(rawText),
    extractFirstJsonValue(rawText) ?? ""
  ].map((candidate) => candidate.trim()).filter(Boolean)));
  let latestError: unknown;

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch (error) {
      latestError = error;
    }
  }

  throw latestError instanceof Error ? latestError : new Error("Unable to parse structured JSON output.");
}

function stripMarkdownFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
  return fenced?.[1]?.trim() ?? trimmed;
}

function extractFirstJsonValue(rawText: string): string | undefined {
  const text = stripMarkdownFence(rawText);

  for (let start = 0; start < text.length; start += 1) {
    const char = text[start];

    if (char !== "{" && char !== "[") {
      continue;
    }

    const extracted = extractBalancedJson(text, start);

    if (extracted) {
      return extracted;
    }
  }

  return undefined;
}

function extractBalancedJson(text: string, start: number): string | undefined {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  const stack: string[] = [close];
  let inString = false;
  let escaped = false;

  for (let index = start + 1; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
      continue;
    }

    if (char === "{" || char === "[") {
      stack.push(char === "{" ? "}" : "]");
      continue;
    }

    if (char === "}" || char === "]") {
      if (stack.at(-1) !== char) {
        return undefined;
      }

      stack.pop();

      if (stack.length === 0) {
        return text.slice(start, index + 1);
      }
    }
  }

  return undefined;
}

function inferStructuredCaller(metadata: Record<string, unknown> | undefined): string | undefined {
  const runtime = metadata?.runtime;
  const component = metadata?.component;

  if (typeof runtime === "string") {
    return runtime;
  }

  if (typeof component === "string") {
    return component;
  }

  return undefined;
}

function removeUndefined<T extends Record<string, unknown>>(value: T): T {
  const cleaned = { ...value };

  for (const key of Object.keys(cleaned)) {
    if (cleaned[key] === undefined) {
      delete cleaned[key];
    }
  }

  return cleaned;
}

function mapGeminiError(error: unknown): ModelProviderError {
  if (error instanceof ModelProviderError) {
    return error;
  }

  if (isAbortError(error)) {
    return new ModelTimeoutError("Model provider request was aborted.", error);
  }

  const status = getErrorStatus(error);
  const message = error instanceof Error ? error.message : "Gemini provider request failed.";

  if (status === 429 || /rate limit|quota|resource_exhausted/i.test(message)) {
    return new ModelRateLimitError(message, error);
  }

  if (status === 408 || /timeout|timed out/i.test(message)) {
    return new ModelTimeoutError(message, error);
  }

  return new ModelProviderError(message, error);
}

function isRetryableError(error: ModelProviderError): boolean {
  if (error instanceof ModelRateLimitError || error instanceof ModelTimeoutError) {
    return true;
  }

  const status = getErrorStatus(error.cause);
  const message = error.message;
  return status === 500 || status === 502 || status === 503 || status === 504 || /temporary|temporarily|unavailable|overloaded/i.test(message);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function getErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const status = "status" in error ? (error as { status?: unknown }).status : undefined;
  const code = "code" in error ? (error as { code?: unknown }).code : undefined;
  const candidate = typeof status === "number" ? status : code;

  return typeof candidate === "number" ? candidate : undefined;
}
