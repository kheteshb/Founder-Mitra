import { setTimeout as delay } from "node:timers/promises";

import OpenAI from "openai";

import {
  EmptyModelResponseError,
  MissingModelApiKeyError,
  ModelProviderError,
  ModelRateLimitError,
  ModelTimeoutError,
  StructuredOutputParseError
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

interface OpenAIMessage {
  role: "user" | "assistant" | "system" | "developer";
  content: string;
  type?: "message";
}

interface OpenAIResponseCreateParams {
  model: string;
  input: OpenAIMessage[];
  instructions?: string;
  max_output_tokens?: number;
  temperature?: number;
  reasoning?: {
    effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  };
  text?: {
    format?: {
      type: "json_schema";
      name: string;
      schema: Record<string, unknown>;
      strict?: boolean;
    };
  };
  metadata?: Record<string, string | number | boolean>;
  store?: boolean;
  stream?: boolean;
}

interface OpenAIResponse {
  output_text?: string;
  output?: unknown[];
  usage?: unknown;
  model?: string;
}

interface OpenAIEmbeddingResponse {
  data?: Array<{
    embedding?: number[];
  }>;
}

interface OpenAIRequestOptions {
  signal?: AbortSignal;
  timeout?: number;
}

interface OpenAIStreamEvent {
  type?: string;
  delta?: unknown;
  text?: unknown;
  output_text?: unknown;
  response?: OpenAIResponse;
}

export interface OpenAIApiClient {
  responses: {
    create(params: OpenAIResponseCreateParams, options?: OpenAIRequestOptions): Promise<OpenAIResponse | AsyncIterable<OpenAIStreamEvent>>;
    stream?(params: OpenAIResponseCreateParams, options?: OpenAIRequestOptions): AsyncIterable<OpenAIStreamEvent> | Promise<AsyncIterable<OpenAIStreamEvent>>;
  };
  embeddings: {
    create(params: { model: string; input: string; encoding_format?: "float" }, options?: OpenAIRequestOptions): Promise<OpenAIEmbeddingResponse>;
  };
}

export interface OpenAIProviderOptions {
  apiKey?: string;
  defaultModel?: string;
  defaultStructuredModel?: string;
  defaultEmbeddingModel?: string;
  timeoutMs?: number;
  maxRetries?: number;
  clientFactory?: (apiKey: string) => OpenAIApiClient;
  sleeper?: (milliseconds: number) => Promise<void>;
}

const DEFAULT_MODEL = "gpt-5";
const DEFAULT_EMBEDDING_MODEL = "text-embedding-3-large";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;
const STRUCTURED_OUTPUT_INSTRUCTION =
  "Return valid JSON only. No markdown. No commentary. The JSON must match the supplied schema.";

export class OpenAIProvider implements ModelProvider {
  public readonly name = "openai";

  private readonly apiKey?: string;

  private readonly defaultModel: string;

  private readonly defaultStructuredModel: string;

  private readonly defaultEmbeddingModel: string;

  private readonly timeoutMs: number;

  private readonly maxRetries: number;

  private readonly clientFactory: (apiKey: string) => OpenAIApiClient;

  private readonly sleeper: (milliseconds: number) => Promise<void>;

  private client?: OpenAIApiClient;

  public constructor(options: OpenAIProviderOptions = {}) {
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel ?? DEFAULT_MODEL;
    this.defaultStructuredModel = options.defaultStructuredModel ?? options.defaultModel ?? DEFAULT_MODEL;
    this.defaultEmbeddingModel = options.defaultEmbeddingModel ?? DEFAULT_EMBEDDING_MODEL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.clientFactory = options.clientFactory ?? createDefaultOpenAIClient;
    this.sleeper = options.sleeper ?? ((milliseconds) => delay(milliseconds).then(() => undefined));
  }

  public async generateText(input: GenerateTextInput): Promise<GenerateTextOutput> {
    const model = input.model ?? this.defaultModel;
    const response = await this.createResponseWithRetry(buildTextParams(input, model));
    const text = normalizeOpenAIResponseText(response);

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
    const params = buildStructuredParams(input, model);
    const response = await this.createResponseWithRetry(params);
    const rawText = normalizeOpenAIResponseText(response);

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
      const retryResponse = await this.createResponseWithRetry({
        ...params,
        instructions: combineInstructions(params.instructions, "This is a retry. Return valid JSON only. No markdown. No commentary."),
        input: [
          ...params.input,
          {
            role: "user",
            content: [
              "The previous response was not parseable JSON.",
              "Return valid JSON only. No markdown. No commentary.",
              "The JSON must match this schema:",
              JSON.stringify(input.schema)
            ].join("\n"),
            type: "message"
          }
        ]
      });
      const retryRawText = normalizeOpenAIResponseText(retryResponse);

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

  public async embedText(input: EmbedTextInput): Promise<EmbedTextOutput> {
    const model = input.model ?? this.defaultEmbeddingModel;
    const response = await this.requestWithRetry((signal) =>
      this.getClient().embeddings.create({
        model,
        input: input.text,
        encoding_format: "float"
      }, {
        signal,
        timeout: this.timeoutMs
      })
    );
    const embedding = response.data?.[0]?.embedding;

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
    const model = input.model ?? this.defaultModel;
    const params = buildTextParams(input, model);
    const stream = await this.createResponseStreamWithRetry({
      ...params,
      stream: true
    });
    let emittedText = false;
    let accumulatedText = "";

    try {
      for await (const event of stream) {
        const text = extractOpenAIStreamText(event);
        const delta = normalizeStreamDelta(text, accumulatedText);

        if (!delta) {
          continue;
        }

        emittedText = true;
        accumulatedText += delta;
        yield {
          text: delta,
          raw: event
        };
      }
    } catch (error) {
      throw mapOpenAIError(error);
    }

    if (!emittedText) {
      throw new EmptyModelResponseError();
    }
  }

  private async createResponseWithRetry(params: OpenAIResponseCreateParams): Promise<OpenAIResponse> {
    const response = await this.requestWithRetry((signal) =>
      this.getClient().responses.create(params, {
        signal,
        timeout: this.timeoutMs
      })
    );
    return response as OpenAIResponse;
  }

  private async createResponseStreamWithRetry(params: OpenAIResponseCreateParams): Promise<AsyncIterable<OpenAIStreamEvent>> {
    return this.requestWithRetry(async (signal) => {
      const client = this.getClient();
      const response = await client.responses.create(params, {
        signal,
        timeout: this.timeoutMs
      });

      if (isAsyncIterable(response)) {
        return response;
      }

      if (client.responses.stream) {
        return await client.responses.stream(params, {
          signal,
          timeout: this.timeoutMs
        });
      }

      throw new ModelProviderError("OpenAI streaming response was not iterable.");
    });
  }

  private async requestWithRetry<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    let latestError: ModelProviderError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await this.withTimeout(operation);
      } catch (error) {
        const mappedError = mapOpenAIError(error);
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

  private getClient(): OpenAIApiClient {
    if (!this.apiKey) {
      throw new MissingModelApiKeyError("OpenAI");
    }

    if (!this.client) {
      this.client = this.clientFactory(this.apiKey);
    }

    return this.client;
  }
}

function normalizeStreamDelta(text: string, accumulatedText: string): string {
  if (!text) {
    return "";
  }

  if (text.startsWith(accumulatedText)) {
    return text.slice(accumulatedText.length);
  }

  return text;
}

function createDefaultOpenAIClient(apiKey: string): OpenAIApiClient {
  return new OpenAI({ apiKey }) as unknown as OpenAIApiClient;
}

function buildTextParams(input: GenerateTextInput, model: string): OpenAIResponseCreateParams {
  return removeUndefined({
    model,
    instructions: collectSystemInstruction(input.systemInstruction, input.messages),
    input: mapMessagesToOpenAI(input.messages),
    max_output_tokens: input.maxOutputTokens,
    temperature: supportsTemperature(model) ? input.temperature : undefined,
    reasoning: getReasoningConfig(input.metadata),
    metadata: sanitizeMetadata(input.metadata),
    store: false
  });
}

function buildStructuredParams(input: GenerateStructuredInput, model: string): OpenAIResponseCreateParams {
  return removeUndefined({
    model,
    instructions: combineInstructions(
      collectSystemInstruction(input.systemInstruction, input.messages),
      STRUCTURED_OUTPUT_INSTRUCTION
    ),
    input: mapMessagesToOpenAI(input.messages),
    max_output_tokens: input.maxOutputTokens,
    temperature: supportsTemperature(model) ? input.temperature : undefined,
    reasoning: getReasoningConfig(input.metadata),
    text: {
      format: {
        type: "json_schema" as const,
        name: getStructuredSchemaName(input.metadata),
        schema: input.schema,
        strict: false
      }
    },
    metadata: sanitizeMetadata(input.metadata),
    store: false
  });
}

function mapMessagesToOpenAI(messages: ModelMessage[]): OpenAIMessage[] {
  const mapped = messages.map((message) => ({
    role: message.role,
    content: message.content,
    type: "message" as const
  }));

  if (mapped.length === 0) {
    throw new ModelProviderError("At least one message is required for OpenAI generation.");
  }

  return mapped;
}

function collectSystemInstruction(systemInstruction: string | undefined, messages: ModelMessage[]): string | undefined {
  return combineInstructions(
    systemInstruction,
    ...messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
  );
}

function combineInstructions(...instructions: Array<string | undefined>): string | undefined {
  const combined = instructions.filter((instruction): instruction is string => Boolean(instruction?.trim())).join("\n\n");
  return combined || undefined;
}

function normalizeOpenAIResponseText(response: OpenAIResponse): string {
  const direct = response.output_text?.trim();

  if (direct) {
    return direct;
  }

  return extractOutputText(response.output).trim();
}

function extractOutputText(output: unknown): string {
  if (!Array.isArray(output)) {
    return "";
  }

  const parts: string[] = [];

  for (const item of output) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const content = "content" in item ? (item as { content?: unknown }).content : undefined;

    if (!Array.isArray(content)) {
      continue;
    }

    for (const part of content) {
      if (part && typeof part === "object" && "text" in part && typeof (part as { text?: unknown }).text === "string") {
        parts.push((part as { text: string }).text);
      }
    }
  }

  return parts.join("\n").trim();
}

function extractOpenAIStreamText(event: OpenAIStreamEvent): string {
  if (!event || typeof event !== "object") {
    return "";
  }

  const type = typeof event.type === "string" ? event.type : "";

  if (type === "response.output_text.delta" && typeof event.delta === "string") {
    return event.delta;
  }

  if (type === "response.output_text.delta" && typeof event.text === "string") {
    return event.text;
  }

  if (type === "response.output_text.delta" && typeof event.output_text === "string") {
    return event.output_text;
  }

  if (!type && typeof event.delta === "string") {
    return event.delta;
  }

  const maybeContent = event as Record<string, unknown>;
  const nestedDelta = maybeContent["response.output_text.delta"];

  return typeof nestedDelta === "string" ? nestedDelta : "";
}

function supportsTemperature(model: string): boolean {
  return !/^(gpt-5|o[134]|o\d)/iu.test(model);
}

function sanitizeMetadata(metadata: Record<string, unknown> | undefined): Record<string, string | number | boolean> | undefined {
  if (!metadata) {
    return undefined;
  }

  const sanitized: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(metadata).slice(0, 16)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      sanitized[key.slice(0, 64)] = typeof value === "string" ? value.slice(0, 512) : value;
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function getReasoningConfig(metadata: Record<string, unknown> | undefined): OpenAIResponseCreateParams["reasoning"] | undefined {
  const effort = metadata?.reasoning_effort;

  if (
    effort === "none" ||
    effort === "minimal" ||
    effort === "low" ||
    effort === "medium" ||
    effort === "high" ||
    effort === "xhigh"
  ) {
    return { effort };
  }

  return undefined;
}

function getStructuredSchemaName(metadata: Record<string, unknown> | undefined): string {
  const candidate = inferStructuredCaller(metadata) ?? "structured_output";
  return candidate.replace(/[^a-z0-9_-]/giu, "_").slice(0, 64) || "structured_output";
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

function isAsyncIterable(value: unknown): value is AsyncIterable<OpenAIStreamEvent> {
  return Boolean(value && typeof value === "object" && Symbol.asyncIterator in value);
}

function mapOpenAIError(error: unknown): ModelProviderError {
  if (error instanceof ModelProviderError) {
    return error;
  }

  if (isAbortError(error)) {
    return new ModelTimeoutError("Model provider request was aborted.", error);
  }

  const status = getErrorStatus(error);
  const message = error instanceof Error ? error.message : "OpenAI provider request failed.";

  if (status === 429 || /rate limit|quota/i.test(message)) {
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
  return status === 500 || status === 502 || status === 503 || status === 504 || /temporary|temporarily|unavailable|overloaded/i.test(error.message);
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
