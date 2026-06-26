import { setTimeout as delay } from "node:timers/promises";

import Anthropic from "@anthropic-ai/sdk";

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

interface AnthropicMessage {
  role: "user" | "assistant";
  content: string;
}

interface AnthropicMessageCreateParams {
  model: string;
  max_tokens: number;
  system?: string;
  messages: AnthropicMessage[];
  temperature?: number;
}

interface AnthropicTextBlock {
  type?: string;
  text?: string;
}

interface AnthropicMessageResponse {
  id?: string;
  model?: string;
  content?: AnthropicTextBlock[];
  usage?: unknown;
}

interface AnthropicRequestOptions {
  signal?: AbortSignal;
  timeout?: number;
}

interface AnthropicStreamEvent {
  type?: string;
  delta?: {
    type?: string;
    text?: string;
  };
  content_block?: {
    type?: string;
    text?: string;
  };
}

export interface AnthropicApiClient {
  messages: {
    create(params: AnthropicMessageCreateParams, options?: AnthropicRequestOptions): Promise<AnthropicMessageResponse | AsyncIterable<AnthropicStreamEvent>>;
    stream?(params: AnthropicMessageCreateParams, options?: AnthropicRequestOptions): AsyncIterable<AnthropicStreamEvent> | Promise<AsyncIterable<AnthropicStreamEvent>>;
  };
}

export interface AnthropicProviderOptions {
  apiKey?: string;
  defaultModel?: string;
  defaultStructuredModel?: string;
  defaultMaxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  clientFactory?: (apiKey: string) => AnthropicApiClient;
  sleeper?: (milliseconds: number) => Promise<void>;
}

const DEFAULT_MODEL = "claude-sonnet-4-6";
const DEFAULT_MAX_TOKENS = 1200;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;
const STRUCTURED_OUTPUT_INSTRUCTION =
  "Return valid JSON only. No markdown. No commentary. The JSON must match the supplied schema.";

export class AnthropicProvider implements ModelProvider {
  public readonly name = "anthropic";

  private readonly apiKey?: string;

  private readonly defaultModel: string;

  private readonly defaultStructuredModel: string;

  private readonly defaultMaxTokens: number;

  private readonly timeoutMs: number;

  private readonly maxRetries: number;

  private readonly clientFactory: (apiKey: string) => AnthropicApiClient;

  private readonly sleeper: (milliseconds: number) => Promise<void>;

  private client?: AnthropicApiClient;

  public constructor(options: AnthropicProviderOptions = {}) {
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel ?? DEFAULT_MODEL;
    this.defaultStructuredModel = options.defaultStructuredModel ?? options.defaultModel ?? DEFAULT_MODEL;
    this.defaultMaxTokens = options.defaultMaxTokens ?? DEFAULT_MAX_TOKENS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.clientFactory = options.clientFactory ?? createDefaultAnthropicClient;
    this.sleeper = options.sleeper ?? ((milliseconds) => delay(milliseconds).then(() => undefined));
  }

  public async generateText(input: GenerateTextInput): Promise<GenerateTextOutput> {
    const model = input.model ?? this.defaultModel;
    const response = await this.createMessageWithRetry(buildTextParams(input, model, this.defaultMaxTokens));
    const text = normalizeAnthropicResponseText(response);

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
    const response = await this.createMessageWithRetry(params);
    const rawText = normalizeAnthropicResponseText(response);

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
      const retryResponse = await this.createMessageWithRetry({
        ...params,
        system: combineInstructions(params.system, "This is a retry. Return valid JSON only. No markdown. No commentary."),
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
      const retryRawText = normalizeAnthropicResponseText(retryResponse);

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
    throw new UnsupportedModelCapabilityError("Anthropic", "embedText");
  }

  public async *streamText(input: GenerateTextInput): AsyncIterable<StreamTextChunk> {
    const model = input.model ?? this.defaultModel;
    const stream = await this.createMessageStreamWithRetry(buildTextParams(input, model, this.defaultMaxTokens));
    let emittedText = false;

    try {
      for await (const event of stream) {
        if (event.type === "message_stop") {
          break;
        }

        const text = extractAnthropicStreamText(event);

        if (!text) {
          continue;
        }

        emittedText = true;
        yield {
          text,
          raw: {
            event,
            model
          }
        };
      }
    } catch (error) {
      throw mapAnthropicError(error);
    }

    if (!emittedText) {
      throw new EmptyModelResponseError();
    }
  }

  private async createMessageWithRetry(params: AnthropicMessageCreateParams): Promise<AnthropicMessageResponse> {
    const response = await this.requestWithRetry((signal) =>
      this.getClient().messages.create(params, {
        signal,
        timeout: this.timeoutMs
      })
    );

    if (isAsyncIterable(response)) {
      throw new ModelProviderError("Anthropic returned a streaming response for a non-streaming request.");
    }

    return response;
  }

  private async createMessageStreamWithRetry(params: AnthropicMessageCreateParams): Promise<AsyncIterable<AnthropicStreamEvent>> {
    return this.requestWithRetry(async (signal) => {
      const client = this.getClient();

      if (client.messages.stream) {
        return await client.messages.stream(params, {
          signal,
          timeout: this.timeoutMs
        });
      }

      const response = await client.messages.create(params, {
        signal,
        timeout: this.timeoutMs
      });

      if (isAsyncIterable(response)) {
        return response;
      }

      throw new ModelProviderError("Anthropic streaming response was not iterable.");
    });
  }

  private async requestWithRetry<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    let latestError: ModelProviderError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await this.withTimeout(operation);
      } catch (error) {
        const mappedError = mapAnthropicError(error);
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

  private getClient(): AnthropicApiClient {
    if (!this.apiKey) {
      throw new MissingModelApiKeyError("Anthropic");
    }

    if (!this.client) {
      this.client = this.clientFactory(this.apiKey);
    }

    return this.client;
  }
}

function createDefaultAnthropicClient(apiKey: string): AnthropicApiClient {
  return new Anthropic({ apiKey }) as unknown as AnthropicApiClient;
}

function buildTextParams(input: GenerateTextInput, model: string, defaultMaxTokens: number): AnthropicMessageCreateParams {
  return removeUndefined({
    model,
    max_tokens: input.maxOutputTokens ?? defaultMaxTokens,
    system: collectSystemInstruction(input.systemInstruction, input.messages),
    messages: mapMessagesToAnthropic(input.messages),
    temperature: input.temperature
  });
}

function buildStructuredParams(input: GenerateStructuredInput, model: string, defaultMaxTokens: number): AnthropicMessageCreateParams {
  return removeUndefined({
    model,
    max_tokens: input.maxOutputTokens ?? defaultMaxTokens,
    system: combineInstructions(
      collectSystemInstruction(input.systemInstruction, input.messages),
      STRUCTURED_OUTPUT_INSTRUCTION,
      `JSON schema:\n${JSON.stringify(input.schema)}`
    ),
    messages: mapMessagesToAnthropic(input.messages),
    temperature: input.temperature
  });
}

function mapMessagesToAnthropic(messages: ModelMessage[]): AnthropicMessage[] {
  const mapped = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: message.content
    }));

  if (mapped.length === 0) {
    throw new ModelProviderError("At least one user or assistant message is required for Anthropic generation.");
  }

  return mergeAdjacentMessages(mapped);
}

function mergeAdjacentMessages(messages: AnthropicMessage[]): AnthropicMessage[] {
  const merged: AnthropicMessage[] = [];

  for (const message of messages) {
    const previous = merged.at(-1);

    if (previous?.role === message.role) {
      previous.content = [previous.content, message.content].filter(Boolean).join("\n\n");
      continue;
    }

    merged.push({ ...message });
  }

  return merged;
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

function normalizeAnthropicResponseText(response: AnthropicMessageResponse): string {
  const parts = response.content
    ?.filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text?.trim() ?? "")
    .filter(Boolean) ?? [];

  return parts.join("\n").trim();
}

function extractAnthropicStreamText(event: AnthropicStreamEvent): string {
  if (!event || typeof event !== "object") {
    return "";
  }

  if (event.type === "content_block_delta" && typeof event.delta?.text === "string") {
    return event.delta.text;
  }

  if (event.type === "content_block_start" && event.content_block?.type === "text" && typeof event.content_block.text === "string") {
    return event.content_block.text;
  }

  return "";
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

function isAsyncIterable(value: unknown): value is AsyncIterable<AnthropicStreamEvent> {
  return Boolean(value && typeof value === "object" && Symbol.asyncIterator in value);
}

function mapAnthropicError(error: unknown): ModelProviderError {
  if (error instanceof ModelProviderError) {
    return error;
  }

  if (isAbortError(error)) {
    return new ModelTimeoutError("Model provider request was aborted.", error);
  }

  const status = getErrorStatus(error);
  const message = error instanceof Error ? error.message : "Anthropic provider request failed.";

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
  const statusCode = "statusCode" in error ? (error as { statusCode?: unknown }).statusCode : undefined;
  const code = "code" in error ? (error as { code?: unknown }).code : undefined;
  const candidate = typeof status === "number" ? status : typeof statusCode === "number" ? statusCode : code;

  return typeof candidate === "number" ? candidate : undefined;
}
