import { setTimeout as delay } from "node:timers/promises";

import OpenAI from "openai";

import {
  EmptyModelResponseError,
  MissingModelApiKeyError,
  ModelProviderError,
  ModelRateLimitError,
  ModelTimeoutError,
  StructuredOutputParseError,
  UnsupportedModelCapabilityError
} from "../errors";
import { parseStructuredJson } from "./geminiProvider";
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

interface DeepSeekChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface DeepSeekChatCompletionCreateParams {
  model: string;
  messages: DeepSeekChatMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  response_format?: { type: "json_object" };
}

interface DeepSeekChatCompletionChoice {
  message?: {
    content?: string | null;
  };
  delta?: {
    content?: string | null;
  };
}

interface DeepSeekChatCompletionResponse {
  model?: string;
  choices?: DeepSeekChatCompletionChoice[];
  usage?: unknown;
}

interface DeepSeekRequestOptions {
  signal?: AbortSignal;
  timeout?: number;
}

export interface DeepSeekApiClient {
  chat: {
    completions: {
      create(
        params: DeepSeekChatCompletionCreateParams,
        options?: DeepSeekRequestOptions
      ): Promise<DeepSeekChatCompletionResponse | AsyncIterable<DeepSeekChatCompletionResponse>>;
    };
  };
}

export interface DeepSeekProviderOptions {
  apiKey?: string;
  defaultModel?: string;
  defaultStructuredModel?: string;
  defaultMaxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  baseUrl?: string;
  clientFactory?: (apiKey: string, baseUrl: string) => DeepSeekApiClient;
  sleeper?: (milliseconds: number) => Promise<void>;
}

const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-chat";
const DEFAULT_MAX_TOKENS = 1200;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;
const STRUCTURED_OUTPUT_INSTRUCTION =
  "Return valid JSON only. No markdown. No commentary. The JSON must match the supplied schema.";

export class DeepSeekProvider implements ModelProvider {
  public readonly name = "deepseek";

  private readonly apiKey?: string;

  private readonly defaultModel: string;

  private readonly defaultStructuredModel: string;

  private readonly defaultMaxTokens: number;

  private readonly timeoutMs: number;

  private readonly maxRetries: number;

  private readonly baseUrl: string;

  private readonly clientFactory: (apiKey: string, baseUrl: string) => DeepSeekApiClient;

  private readonly sleeper: (milliseconds: number) => Promise<void>;

  private client?: DeepSeekApiClient;

  public constructor(options: DeepSeekProviderOptions = {}) {
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel ?? DEFAULT_MODEL;
    this.defaultStructuredModel = options.defaultStructuredModel ?? options.defaultModel ?? DEFAULT_MODEL;
    this.defaultMaxTokens = options.defaultMaxTokens ?? DEFAULT_MAX_TOKENS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.clientFactory = options.clientFactory ?? createDefaultDeepSeekClient;
    this.sleeper = options.sleeper ?? ((milliseconds) => delay(milliseconds).then(() => undefined));
  }

  public async generateText(input: GenerateTextInput): Promise<GenerateTextOutput> {
    const model = input.model ?? this.defaultModel;
    const response = await this.createCompletionWithRetry(buildTextParams(input, model, this.defaultMaxTokens));
    const text = normalizeDeepSeekResponseText(response);

    if (!text) {
      throw new EmptyModelResponseError();
    }

    return {
      text,
      raw: response,
      usage: {
        provider: this.name,
        model: response.model ?? model,
        usage: response.usage
      }
    };
  }

  public async generateStructured<T>(input: GenerateStructuredInput): Promise<GenerateStructuredOutput<T>> {
    const model = input.model ?? this.defaultStructuredModel;
    const params = buildStructuredParams(input, model, this.defaultMaxTokens);
    const response = await this.createCompletionWithRetry(params);
    const rawText = normalizeDeepSeekResponseText(response);

    if (!rawText) {
      throw new EmptyModelResponseError("Model provider returned an empty structured response.");
    }

    try {
      const data = parseStructuredJson<T>(rawText);
      return {
        data,
        rawText,
        raw: response,
        usage: {
          provider: this.name,
          model: response.model ?? model,
          usage: response.usage
        }
      };
    } catch {
      const retryResponse = await this.createCompletionWithRetry({
        ...params,
        messages: [
          ...params.messages,
          {
            role: "user",
            content: [
              "The previous response was not parseable JSON.",
              "Return valid JSON only. No markdown. No commentary.",
              "The JSON must match this schema:",
              JSON.stringify(input.schema)
            ].join("\n")
          }
        ]
      });
      const retryRawText = normalizeDeepSeekResponseText(retryResponse);

      if (!retryRawText) {
        throw new EmptyModelResponseError("Model provider returned an empty structured retry response.");
      }

      try {
        const data = parseStructuredJson<T>(retryRawText);
        return {
          data,
          rawText: retryRawText,
          raw: retryResponse,
          usage: {
            provider: this.name,
            model: retryResponse.model ?? model,
            usage: retryResponse.usage
          }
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

  public async embedText(_input: EmbedTextInput): Promise<EmbedTextOutput> {
    throw new UnsupportedModelCapabilityError("DeepSeek", "embedText");
  }

  public async *streamText(input: GenerateTextInput): AsyncIterable<StreamTextChunk> {
    const model = input.model ?? this.defaultModel;
    const stream = await this.createCompletionStreamWithRetry(buildTextParams(input, model, this.defaultMaxTokens));
    let emittedText = false;

    try {
      for await (const chunk of stream) {
        const text = extractDeepSeekStreamText(chunk);

        if (!text) {
          continue;
        }

        emittedText = true;
        yield {
          text,
          raw: {
            chunk,
            model
          }
        };
      }
    } catch (error) {
      throw mapDeepSeekError(error);
    }

    if (!emittedText) {
      throw new EmptyModelResponseError();
    }
  }

  private async createCompletionWithRetry(
    params: DeepSeekChatCompletionCreateParams
  ): Promise<DeepSeekChatCompletionResponse> {
    const response = await this.requestWithRetry((signal) =>
      this.getClient().chat.completions.create(params, {
        signal,
        timeout: this.timeoutMs
      })
    );

    if (isAsyncIterable(response)) {
      throw new ModelProviderError("DeepSeek returned a streaming response for a non-streaming request.");
    }

    return response;
  }

  private async createCompletionStreamWithRetry(
    params: DeepSeekChatCompletionCreateParams
  ): Promise<AsyncIterable<DeepSeekChatCompletionResponse>> {
    return this.requestWithRetry((signal) =>
      this.getClient().chat.completions.create(
        {
          ...params,
          stream: true
        },
        {
          signal,
          timeout: this.timeoutMs
        }
      ).then((response) => {
        if (!isAsyncIterable(response)) {
          throw new ModelProviderError("DeepSeek streaming response was not iterable.");
        }

        return response;
      })
    );
  }

  private async requestWithRetry<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    let latestError: ModelProviderError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await this.withTimeout(operation);
      } catch (error) {
        const mappedError = mapDeepSeekError(error);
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

  private getClient(): DeepSeekApiClient {
    if (!this.apiKey) {
      throw new MissingModelApiKeyError("DeepSeek");
    }

    if (!this.client) {
      this.client = this.clientFactory(this.apiKey, this.baseUrl);
    }

    return this.client;
  }
}

function createDefaultDeepSeekClient(apiKey: string, baseUrl: string): DeepSeekApiClient {
  return new OpenAI({
    apiKey,
    baseURL: baseUrl
  }) as unknown as DeepSeekApiClient;
}

function buildTextParams(
  input: GenerateTextInput,
  model: string,
  defaultMaxTokens: number
): DeepSeekChatCompletionCreateParams {
  return removeUndefined({
    model,
    max_tokens: input.maxOutputTokens ?? defaultMaxTokens,
    messages: mapMessagesToDeepSeek(input.systemInstruction, input.messages),
    temperature: input.temperature
  });
}

function buildStructuredParams(
  input: GenerateStructuredInput,
  model: string,
  defaultMaxTokens: number
): DeepSeekChatCompletionCreateParams {
  return removeUndefined({
    model,
    max_tokens: input.maxOutputTokens ?? defaultMaxTokens,
    messages: mapMessagesToDeepSeek(
      combineInstructions(
        input.systemInstruction,
        STRUCTURED_OUTPUT_INSTRUCTION,
        `JSON schema:\n${JSON.stringify(input.schema)}`
      ),
      input.messages
    ),
    temperature: input.temperature,
    response_format: { type: "json_object" as const }
  });
}

function mapMessagesToDeepSeek(systemInstruction: string | undefined, messages: ModelMessage[]): DeepSeekChatMessage[] {
  const mapped: DeepSeekChatMessage[] = [];
  const system = combineInstructions(
    systemInstruction,
    ...messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
  );

  if (system) {
    mapped.push({ role: "system", content: system });
  }

  for (const message of messages.filter((entry) => entry.role !== "system")) {
    mapped.push({
      role: message.role === "assistant" ? "assistant" : "user",
      content: message.content
    });
  }

  if (mapped.length === 0) {
    throw new ModelProviderError("At least one message is required for DeepSeek generation.");
  }

  return mergeAdjacentMessages(mapped);
}

function mergeAdjacentMessages(messages: DeepSeekChatMessage[]): DeepSeekChatMessage[] {
  const merged: DeepSeekChatMessage[] = [];

  for (const message of messages) {
    const previous = merged.at(-1);

    if (previous?.role === message.role && previous.role !== "system") {
      previous.content = [previous.content, message.content].filter(Boolean).join("\n\n");
      continue;
    }

    merged.push({ ...message });
  }

  return merged;
}

function combineInstructions(...instructions: Array<string | undefined>): string | undefined {
  const combined = instructions.filter((instruction): instruction is string => Boolean(instruction?.trim())).join("\n\n");
  return combined || undefined;
}

function normalizeDeepSeekResponseText(response: DeepSeekChatCompletionResponse): string {
  return response.choices?.[0]?.message?.content?.trim() ?? "";
}

function extractDeepSeekStreamText(chunk: DeepSeekChatCompletionResponse): string {
  const delta = chunk.choices?.[0]?.delta?.content;
  return typeof delta === "string" ? delta : "";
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

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return Boolean(value) && typeof (value as AsyncIterable<T>)[Symbol.asyncIterator] === "function";
}

function isRetryableError(error: ModelProviderError): boolean {
  return error instanceof ModelRateLimitError || error instanceof ModelTimeoutError;
}

function mapDeepSeekError(error: unknown): ModelProviderError {
  if (error instanceof ModelProviderError) {
    return error;
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();

    if (message.includes("rate limit") || message.includes("429")) {
      return new ModelRateLimitError(error.message);
    }

    if (message.includes("timeout") || message.includes("aborted")) {
      return new ModelTimeoutError(error.message);
    }

    return new ModelProviderError(error.message, { cause: error });
  }

  return new ModelProviderError(String(error));
}
