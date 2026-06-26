import test from "node:test";
import assert from "node:assert/strict";

import {
  AnthropicProvider,
  createModelProvider,
  GeminiProvider,
  MissingModelApiKeyError,
  OpenAIProvider,
  parseStructuredJson,
  StructuredOutputParseError,
  UnsupportedModelCapabilityError,
  type AnthropicApiClient,
  type GeminiApiClient,
  type OpenAIApiClient
} from "../src/modules/models";

type AnthropicMessageParams = Parameters<AnthropicApiClient["messages"]["create"]>[0];
type GenerateParams = Parameters<GeminiApiClient["models"]["generateContent"]>[0];
type EmbedParams = Parameters<GeminiApiClient["models"]["embedContent"]>[0];
type OpenAIResponseParams = Parameters<OpenAIApiClient["responses"]["create"]>[0];
type OpenAIEmbeddingParams = Parameters<OpenAIApiClient["embeddings"]["create"]>[0];

class FakeAnthropicClient implements AnthropicApiClient {
  public response: {
    content: Array<{ type: string; text: string }>;
    model: string;
    usage?: unknown;
  } = {
    content: [{ type: "text", text: "sample response" }],
    model: "claude-sonnet-4-6",
    usage: { input_tokens: 2, output_tokens: 1 }
  };

  public responseQueue: typeof this.response[] = [];

  public lastMessageParams?: AnthropicMessageParams;

  public messageCalls = 0;

  public streamEvents = [
    { type: "content_block_delta", delta: { type: "text_delta", text: "hello " } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "stream" } }
  ];

  public readonly messages = {
    create: async (params: AnthropicMessageParams) => {
      this.lastMessageParams = params;
      this.messageCalls += 1;
      return this.responseQueue.shift() ?? this.response;
    },
    stream: (params: AnthropicMessageParams) => this.stream(params)
  } as AnthropicApiClient["messages"];

  private async *stream(params: AnthropicMessageParams) {
    this.lastMessageParams = params;
    this.messageCalls += 1;

    for (const event of this.streamEvents) {
      yield event;
    }
  }
}

class FakeGeminiClient implements GeminiApiClient {
  public generateResponse: Awaited<ReturnType<GeminiApiClient["models"]["generateContent"]>> = {
    text: "sample response",
    usageMetadata: { totalTokenCount: 3 }
  };

  public embedResponse: Awaited<ReturnType<GeminiApiClient["models"]["embedContent"]>> = {
    embeddings: [{ values: [0.1, 0.2, 0.3] }]
  };

  public lastGenerateParams?: GenerateParams;

  public generateCalls = 0;

  public lastEmbedParams?: EmbedParams;

  public readonly models = {
    generateContent: async (params: GenerateParams) => {
      this.lastGenerateParams = params;
      this.generateCalls += 1;
      return this.generateResponse;
    },
    embedContent: async (params: EmbedParams) => {
      this.lastEmbedParams = params;
      return this.embedResponse;
    }
  };
}

class FakeOpenAIClient implements OpenAIApiClient {
  public response: { output_text: string; model: string; usage?: unknown } = {
    output_text: "sample response",
    model: "gpt-5",
    usage: { total_tokens: 3 }
  };

  public embeddingResponse = {
    data: [{ embedding: [0.1, 0.2, 0.3] }]
  };

  public lastResponseParams?: OpenAIResponseParams;

  public lastEmbeddingParams?: OpenAIEmbeddingParams;

  public responseCalls = 0;

  public streamEvents: Array<{ type: string; delta?: string }> = [
    { type: "response.output_text.delta", delta: "hello " },
    { type: "response.output_text.delta", delta: "stream" }
  ];

  public readonly responses = {
    create: async (params: OpenAIResponseParams) => {
      this.lastResponseParams = params;
      this.responseCalls += 1;
      if (params.stream) {
        return this.stream(params);
      }
      return this.response;
    },
    stream: (params: OpenAIResponseParams) => this.stream(params)
  } as OpenAIApiClient["responses"];

  public readonly embeddings = {
    create: async (params: OpenAIEmbeddingParams) => {
      this.lastEmbeddingParams = params;
      return this.embeddingResponse;
    }
  };

  private async *stream(params: OpenAIResponseParams) {
    this.lastResponseParams = params;
    this.responseCalls += 1;
    for (const event of this.streamEvents) {
      yield event;
    }
  }
}

test("provider factory returns Anthropic provider by default", () => {
  const provider = createModelProvider({
    env: {},
    loadEnvFile: false
  });

  assert.equal(provider.name, "anthropic");
});

test("provider factory can return Anthropic provider without OpenAI or Gemini env", () => {
  const provider = createModelProvider({
    env: {
      MODEL_PROVIDER: "anthropic",
      ANTHROPIC_MODEL: "claude-sonnet-4-6",
      ANTHROPIC_STRUCTURED_MODEL: "claude-sonnet-4-6"
    },
    loadEnvFile: false
  });

  assert.equal(provider.name, "anthropic");
});

test("provider factory can return Gemini provider as legacy fallback", () => {
  const provider = createModelProvider({
    env: { MODEL_PROVIDER: "gemini" },
    loadEnvFile: false
  });

  assert.equal(provider.name, "gemini");
});

test("provider factory returns OpenAI provider without requiring Gemini env", () => {
  const provider = createModelProvider({
    env: {
      MODEL_PROVIDER: "openai",
      OPENAI_MODEL: "gpt-5"
    },
    loadEnvFile: false
  });

  assert.equal(provider.name, "openai");
});

test("provider factory returns DeepSeek provider without requiring OpenAI env", () => {
  const provider = createModelProvider({
    env: {
      MODEL_PROVIDER: "deepseek",
      DEEPSEEK_MODEL: "deepseek-chat"
    },
    loadEnvFile: false
  });

  assert.equal(provider.name, "deepseek");
});

test("missing Anthropic API key throws only when a provider call is made", async () => {
  const provider = new AnthropicProvider({
    defaultModel: "claude-sonnet-4-6",
    clientFactory: () => {
      throw new Error("client factory should not be called without an API key");
    }
  });

  await assert.rejects(
    () =>
      provider.generateText({
        messages: [{ role: "user", content: "Hello" }]
      }),
    MissingModelApiKeyError
  );
});

test("Anthropic generateText maps system, messages, model, max tokens, and preserves raw response", async () => {
  const fakeClient = new FakeAnthropicClient();
  fakeClient.response = {
    content: [{ type: "text", text: "  hello founder  " }],
    model: "claude-sonnet-4-6",
    usage: { input_tokens: 3, output_tokens: 2 }
  };
  const provider = new AnthropicProvider({
    apiKey: "test-key",
    defaultModel: "claude-sonnet-4-6",
    defaultMaxTokens: 1200,
    clientFactory: () => fakeClient
  });

  const output = await provider.generateText({
    systemInstruction: "Be concise.",
    messages: [
      { role: "system", content: "Prefer practical advice." },
      { role: "user", content: "What now?" },
      { role: "assistant", content: "Pick the bottleneck." }
    ],
    model: "claude-sonnet-4-6",
    temperature: 0.2,
    maxOutputTokens: 64
  });

  assert.equal(output.text, "hello founder");
  assert.equal(output.raw, fakeClient.response);
  assert.equal((output.usage as { provider?: string; model?: string }).provider, "anthropic");
  assert.equal((output.usage as { provider?: string; model?: string }).model, "claude-sonnet-4-6");
  assert.equal(fakeClient.lastMessageParams?.model, "claude-sonnet-4-6");
  assert.equal(fakeClient.lastMessageParams?.max_tokens, 64);
  assert.equal(fakeClient.lastMessageParams?.temperature, 0.2);
  assert.match(fakeClient.lastMessageParams?.system ?? "", /Be concise/);
  assert.match(fakeClient.lastMessageParams?.system ?? "", /Prefer practical advice/);
  assert.deepEqual(fakeClient.lastMessageParams?.messages.map((message) => message.role), ["user", "assistant"]);
});

test("Anthropic generateStructured parses valid JSON with strict schema instructions", async () => {
  const fakeClient = new FakeAnthropicClient();
  fakeClient.response = {
    content: [{ type: "text", text: "{\"ok\":true}" }],
    model: "claude-sonnet-4-6",
    usage: { input_tokens: 4, output_tokens: 2 }
  };
  const provider = new AnthropicProvider({
    apiKey: "test-key",
    defaultStructuredModel: "claude-sonnet-4-6",
    clientFactory: () => fakeClient
  });

  const output = await provider.generateStructured<{ ok: boolean }>({
    messages: [{ role: "user", content: "Return ok true." }],
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" }
      },
      required: ["ok"]
    },
    metadata: { component: "test_component" }
  });

  assert.deepEqual(output.data, { ok: true });
  assert.equal(output.rawText, "{\"ok\":true}");
  assert.match(fakeClient.lastMessageParams?.system ?? "", /Return valid JSON only/);
  assert.match(fakeClient.lastMessageParams?.system ?? "", /"ok"/);
});

test("Anthropic generateStructured retries malformed output before throwing", async () => {
  const fakeClient = new FakeAnthropicClient();
  fakeClient.response = {
    content: [{ type: "text", text: "not-json" }],
    model: "claude-sonnet-4-6",
    usage: {}
  };
  const provider = new AnthropicProvider({
    apiKey: "test-key",
    defaultStructuredModel: "claude-sonnet-4-6",
    clientFactory: () => fakeClient
  });

  let thrown: unknown;

  try {
    await provider.generateStructured<{ ok: boolean }>({
      messages: [{ role: "user", content: "Return ok true." }],
      schema: { type: "object" },
      metadata: { runtime: "test_component" }
    });
  } catch (error) {
    thrown = error;
  }

  assert.ok(thrown instanceof StructuredOutputParseError);
  assert.equal(fakeClient.messageCalls, 2);
  assert.match(thrown.rawTextPreview, /not-json/);
  assert.equal(thrown.provider, "anthropic");
  assert.equal(thrown.model, "claude-sonnet-4-6");
  assert.equal(thrown.component, "test_component");
});

test("Anthropic streamText yields chunks progressively", async () => {
  const fakeClient = new FakeAnthropicClient();
  const provider = new AnthropicProvider({
    apiKey: "test-key",
    defaultModel: "claude-sonnet-4-6",
    clientFactory: () => fakeClient
  });
  const chunks: string[] = [];

  for await (const chunk of provider.streamText({
    systemInstruction: "Be concise.",
    messages: [{ role: "user", content: "Hello" }]
  })) {
    chunks.push(chunk.text);
  }

  assert.deepEqual(chunks, ["hello ", "stream"]);
  assert.equal(fakeClient.lastMessageParams?.model, "claude-sonnet-4-6");
});

test("Anthropic embedText fails explicitly because Claude does not provide embeddings", async () => {
  const provider = new AnthropicProvider({
    apiKey: "test-key",
    defaultModel: "claude-sonnet-4-6",
    clientFactory: () => new FakeAnthropicClient()
  });

  await assert.rejects(
    () => provider.embedText({ text: "Founder clarity." }),
    UnsupportedModelCapabilityError
  );
});

test("missing OpenAI API key throws only when a provider call is made", async () => {
  const provider = new OpenAIProvider({
    defaultModel: "gpt-5",
    clientFactory: () => {
      throw new Error("client factory should not be called without an API key");
    }
  });

  await assert.rejects(
    () =>
      provider.generateText({
        messages: [{ role: "user", content: "Hello" }]
      }),
    MissingModelApiKeyError
  );
});

test("OpenAI generateText maps instructions, messages, model, and preserves raw response", async () => {
  const fakeClient = new FakeOpenAIClient();
  fakeClient.response = {
    output_text: "  hello founder  ",
    model: "gpt-5",
    usage: { total_tokens: 4 }
  };
  const provider = new OpenAIProvider({
    apiKey: "test-key",
    defaultModel: "gpt-5",
    clientFactory: () => fakeClient
  });

  const output = await provider.generateText({
    systemInstruction: "Be concise.",
    messages: [
      { role: "system", content: "Prefer practical advice." },
      { role: "user", content: "What now?" },
      { role: "assistant", content: "Pick the bottleneck." }
    ],
    model: "gpt-5",
    temperature: 0.2,
    maxOutputTokens: 64,
    metadata: { reasoning_effort: "minimal" }
  });

  assert.equal(output.text, "hello founder");
  assert.equal(output.raw, fakeClient.response);
  assert.equal((output.usage as { provider?: string; model?: string }).provider, "openai");
  assert.equal((output.usage as { provider?: string; model?: string }).model, "gpt-5");
  assert.equal(fakeClient.lastResponseParams?.model, "gpt-5");
  assert.equal(fakeClient.lastResponseParams?.temperature, undefined);
  assert.deepEqual(fakeClient.lastResponseParams?.reasoning, { effort: "minimal" });
  assert.equal(fakeClient.lastResponseParams?.max_output_tokens, 64);
  assert.match(fakeClient.lastResponseParams?.instructions ?? "", /Be concise/);
  assert.match(fakeClient.lastResponseParams?.instructions ?? "", /Prefer practical advice/);
  assert.deepEqual(fakeClient.lastResponseParams?.input.map((message) => message.role), ["system", "user", "assistant"]);
});

test("OpenAI generateStructured uses JSON schema and returns parsed output", async () => {
  const fakeClient = new FakeOpenAIClient();
  fakeClient.response = {
    output_text: "{\"ok\":true}",
    model: "gpt-5",
    usage: { total_tokens: 5 }
  };
  const provider = new OpenAIProvider({
    apiKey: "test-key",
    defaultStructuredModel: "gpt-5",
    clientFactory: () => fakeClient
  });

  const output = await provider.generateStructured<{ ok: boolean }>({
    messages: [{ role: "user", content: "Return ok true." }],
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" }
      },
      required: ["ok"]
    },
    metadata: { component: "test_component" }
  });

  assert.deepEqual(output.data, { ok: true });
  assert.equal(output.rawText, "{\"ok\":true}");
  assert.equal(fakeClient.lastResponseParams?.text?.format?.type, "json_schema");
  assert.equal(fakeClient.lastResponseParams?.text?.format?.name, "test_component");
  assert.deepEqual(fakeClient.lastResponseParams?.text?.format?.schema, {
    type: "object",
    properties: {
      ok: { type: "boolean" }
    },
    required: ["ok"]
  });
});

test("OpenAI generateStructured retries and throws clean parse errors", async () => {
  const fakeClient = new FakeOpenAIClient();
  fakeClient.response = {
    output_text: "not-json",
    model: "gpt-5"
  };
  const provider = new OpenAIProvider({
    apiKey: "test-key",
    defaultStructuredModel: "gpt-5",
    clientFactory: () => fakeClient
  });

  let thrown: unknown;

  try {
    await provider.generateStructured<{ ok: boolean }>({
      messages: [{ role: "user", content: "Return ok true." }],
      schema: { type: "object" },
      metadata: { component: "test_component" }
    });
  } catch (error) {
    thrown = error;
  }

  assert.ok(thrown instanceof StructuredOutputParseError);
  assert.equal(fakeClient.responseCalls, 2);
  assert.match(thrown.rawTextPreview, /not-json/);
  assert.equal(thrown.provider, "openai");
  assert.equal(thrown.model, "gpt-5");
  assert.equal(thrown.component, "test_component");
});

test("OpenAI embedText returns embedding values and supports model override", async () => {
  const fakeClient = new FakeOpenAIClient();
  fakeClient.embeddingResponse = {
    data: [{ embedding: [0.4, 0.5, 0.6] }]
  };
  const provider = new OpenAIProvider({
    apiKey: "test-key",
    defaultEmbeddingModel: "text-embedding-3-large",
    clientFactory: () => fakeClient
  });

  const output = await provider.embedText({
    text: "Founder clarity.",
    model: "text-embedding-3-small"
  });

  assert.deepEqual(output.embedding, [0.4, 0.5, 0.6]);
  assert.equal(output.model, "text-embedding-3-small");
  assert.equal(fakeClient.lastEmbeddingParams?.model, "text-embedding-3-small");
  assert.equal(fakeClient.lastEmbeddingParams?.input, "Founder clarity.");
});

test("OpenAI streamText yields text chunks and marks request as streaming", async () => {
  const fakeClient = new FakeOpenAIClient();
  const provider = new OpenAIProvider({
    apiKey: "test-key",
    defaultModel: "gpt-5",
    clientFactory: () => fakeClient
  });
  const chunks: string[] = [];

  for await (const chunk of provider.streamText({
    systemInstruction: "Be concise.",
    messages: [{ role: "user", content: "Hello" }],
    metadata: { reasoning_effort: "minimal" }
  })) {
    chunks.push(chunk.text);
  }

  assert.deepEqual(chunks, ["hello ", "stream"]);
  assert.equal(fakeClient.lastResponseParams?.stream, true);
  assert.equal(fakeClient.lastResponseParams?.model, "gpt-5");
});

test("OpenAI streamText tolerates cumulative snapshot deltas", async () => {
  const fakeClient = new FakeOpenAIClient();
  fakeClient.streamEvents = [
    { type: "response.output_text.delta", delta: "hello" },
    { type: "response.output_text.delta", delta: "hello world" },
    { type: "response.output_text.delta", delta: "hello world" }
  ];
  const provider = new OpenAIProvider({
    apiKey: "test-key",
    defaultModel: "gpt-5",
    clientFactory: () => fakeClient
  });
  const chunks: string[] = [];

  for await (const chunk of provider.streamText({
    messages: [{ role: "user", content: "Hello" }]
  })) {
    chunks.push(chunk.text);
  }

  assert.deepEqual(chunks, ["hello", " world"]);
});

test("missing Gemini API key throws only when a provider call is made", async () => {
  const provider = new GeminiProvider({
    defaultModel: "gemini-test",
    defaultEmbeddingModel: "embedding-test",
    clientFactory: () => {
      throw new Error("client factory should not be called without an API key");
    }
  });

  await assert.rejects(
    () =>
      provider.generateText({
        messages: [{ role: "user", content: "Hello" }]
      }),
    MissingModelApiKeyError
  );
});

test("generateText returns text and maps messages, model override, and system instructions", async () => {
  const fakeClient = new FakeGeminiClient();
  fakeClient.generateResponse = {
    text: "  hello founder  ",
    usageMetadata: { totalTokenCount: 4 }
  };
  const provider = new GeminiProvider({
    apiKey: "test-key",
    defaultModel: "gemini-default",
    clientFactory: () => fakeClient
  });

  const output = await provider.generateText({
    systemInstruction: "Be concise.",
    messages: [
      { role: "system", content: "Prefer practical advice." },
      { role: "user", content: "What now?" },
      { role: "assistant", content: "Pick the bottleneck." }
    ],
    model: "gemini-override",
    temperature: 0.2,
    maxOutputTokens: 64
  });

  assert.equal(output.text, "hello founder");
  assert.equal(output.usage, fakeClient.generateResponse.usageMetadata);
  assert.equal(fakeClient.lastGenerateParams?.model, "gemini-override");
  assert.deepEqual(
    fakeClient.lastGenerateParams?.contents.map((content) => content.role),
    ["user", "model"]
  );
  assert.match(fakeClient.lastGenerateParams?.config?.systemInstruction ?? "", /Be concise\./);
  assert.match(fakeClient.lastGenerateParams?.config?.systemInstruction ?? "", /Prefer practical advice\./);
  assert.equal(fakeClient.lastGenerateParams?.config?.temperature, 0.2);
  assert.equal(fakeClient.lastGenerateParams?.config?.maxOutputTokens, 64);
});

test("generateStructured parses valid JSON", async () => {
  const fakeClient = new FakeGeminiClient();
  fakeClient.generateResponse = {
    text: "{\"ok\":true}",
    usageMetadata: { totalTokenCount: 5 }
  };
  const provider = new GeminiProvider({
    apiKey: "test-key",
    defaultModel: "gemini-default",
    clientFactory: () => fakeClient
  });

  const output = await provider.generateStructured<{ ok: boolean }>({
    messages: [{ role: "user", content: "Return ok true." }],
    schema: {
      type: "object",
      properties: {
        ok: { type: "boolean" }
      },
      required: ["ok"]
    }
  });

  assert.deepEqual(output.data, { ok: true });
  assert.equal(output.rawText, "{\"ok\":true}");
  assert.equal(fakeClient.lastGenerateParams?.config?.responseMimeType, "application/json");
  assert.deepEqual(fakeClient.lastGenerateParams?.config?.responseSchema, {
    type: "object",
    properties: {
      ok: { type: "boolean" }
    },
    required: ["ok"]
  });
  assert.match(fakeClient.lastGenerateParams?.config?.systemInstruction ?? "", /Return JSON only/);
});

test("structured JSON parser handles markdown fences, surrounding text, arrays, and objects", () => {
  assert.deepEqual(parseStructuredJson<{ ok: boolean }>("```json\n{\"ok\":true}\n```"), { ok: true });
  assert.deepEqual(parseStructuredJson<{ ok: boolean }>("Here is JSON:\n{\"ok\":true}\nThanks"), { ok: true });
  assert.deepEqual(parseStructuredJson<Array<{ ok: boolean }>>("```json\n[{\"ok\":true}]\n```"), [{ ok: true }]);
});

test("generateStructured retries once and throws a clean parse error for invalid JSON", async () => {
  const fakeClient = new FakeGeminiClient();
  fakeClient.generateResponse = {
    text: "not-json"
  };
  const provider = new GeminiProvider({
    apiKey: "test-key",
    defaultModel: "gemini-default",
    clientFactory: () => fakeClient
  });

  let thrown: unknown;

  try {
    await provider.generateStructured<{ ok: boolean }>({
        messages: [{ role: "user", content: "Return ok true." }],
        schema: { type: "object" },
        metadata: { runtime: "test_component" }
      });
  } catch (error) {
    thrown = error;
  }

  assert.ok(thrown instanceof StructuredOutputParseError);
  assert.equal(fakeClient.generateCalls, 2);
  assert.match(thrown.rawTextPreview, /not-json/);
  assert.equal(thrown.component, "test_component");
});

test("embedText returns embedding values and supports model override", async () => {
  const fakeClient = new FakeGeminiClient();
  fakeClient.embedResponse = {
    embeddings: [{ values: [0.4, 0.5, 0.6] }]
  };
  const provider = new GeminiProvider({
    apiKey: "test-key",
    defaultEmbeddingModel: "embedding-default",
    clientFactory: () => fakeClient
  });

  const output = await provider.embedText({
    text: "Founder clarity.",
    model: "embedding-override"
  });

  assert.deepEqual(output.embedding, [0.4, 0.5, 0.6]);
  assert.equal(output.model, "embedding-override");
  assert.equal(fakeClient.lastEmbedParams?.model, "embedding-override");
  assert.equal(fakeClient.lastEmbedParams?.contents, "Founder clarity.");
});
