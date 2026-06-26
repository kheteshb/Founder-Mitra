export type ModelMessageRole = "user" | "assistant" | "system";

export interface ModelMessage {
  role: ModelMessageRole;
  content: string;
}

export type JsonSchema = Record<string, unknown>;

export interface GenerateTextInput {
  systemInstruction?: string;
  messages: ModelMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface GenerateTextOutput {
  text: string;
  raw?: unknown;
  usage?: unknown;
}

export interface GenerateStructuredInput {
  systemInstruction?: string;
  messages: ModelMessage[];
  schema: JsonSchema;
  temperature?: number;
  maxOutputTokens?: number;
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface GenerateStructuredOutput<T> {
  data: T;
  rawText: string;
  raw?: unknown;
  usage?: unknown;
}

export interface EmbedTextInput {
  text: string;
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface EmbedTextOutput {
  embedding: number[];
  model: string;
  raw?: unknown;
}

export interface StreamTextChunk {
  text: string;
  raw?: unknown;
}

export interface ModelProvider {
  readonly name: string;
  generateText(input: GenerateTextInput): Promise<GenerateTextOutput>;
  generateStructured<T>(input: GenerateStructuredInput): Promise<GenerateStructuredOutput<T>>;
  embedText(input: EmbedTextInput): Promise<EmbedTextOutput>;
  streamText?(input: GenerateTextInput): AsyncIterable<StreamTextChunk>;
}
