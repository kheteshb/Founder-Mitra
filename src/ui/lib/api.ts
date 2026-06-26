export interface UiApiClientOptions {
  fetchImpl?: typeof fetch;
}

export function createUiApiClient(options: UiApiClientOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetchImpl(path, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init?.headers ?? {})
      }
    });
    const text = await response.text();
    const body = text ? JSON.parse(text) as unknown : {};

    if (!response.ok) {
      const message = typeof body === "object" && body && "message" in body
        ? String((body as { message?: unknown }).message)
        : `Request failed with ${response.status}`;
      throw new Error(message);
    }

    return body as T;
  }

  return {
    sendChatMessage(input: {
      conversation_id?: string;
      message: string;
      debug?: boolean;
      runCritic?: boolean;
      memoryWriteback?: boolean;
    }) {
      return request("/api/chat", {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    streamChatMessage(input: {
      conversation_id?: string;
      message: string;
      debug?: boolean;
      runCritic?: boolean;
      memoryWriteback?: boolean;
    }, handlers: {
      onToken?: (text: string) => void;
      onSegmentBreak?: () => void;
      onTrace?: (trace: unknown) => void;
      onReady?: (data: { conversation_id?: string }) => void;
    } = {}) {
      return streamChat(fetchImpl, input, handlers);
    },
    generateProactiveMessage(input: {
      type: string;
      conversation_id?: string;
      dryRun?: boolean;
      debug?: boolean;
    }) {
      return request("/api/proactive", {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    listMemory(type?: string) {
      return request(`/api/memory${type ? `?type=${encodeURIComponent(type)}` : ""}`);
    },
    createMemory(input: {
      memoryType: string;
      title: string;
      content: string;
      importanceScore?: number;
      confidenceScore?: number | null;
      status?: string;
    }) {
      return request("/api/memory", {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    updateMemory(id: string, input: Record<string, unknown>) {
      return request(`/api/memory/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input)
      });
    },
    markMemoryOutdated(id: string) {
      return request(`/api/memory/${encodeURIComponent(id)}/outdated`, {
        method: "POST",
        body: "{}"
      });
    },
    listCommitments(status = "open") {
      return request(`/api/commitments?status=${encodeURIComponent(status)}`);
    },
    listDecisions() {
      return request("/api/decisions");
    },
    listSources(params: Record<string, string> = {}) {
      const search = new URLSearchParams(params).toString();
      return request(`/api/sources${search ? `?${search}` : ""}`);
    },
    listPersonaFiles() {
      return request("/api/persona-files");
    },
    getPersonaFile(slug: string) {
      return request(`/api/persona-files/${encodeURIComponent(slug)}`);
    }
  };
}

async function streamChat(
  fetchImpl: typeof fetch,
  input: {
    conversation_id?: string;
    message: string;
    debug?: boolean;
    runCritic?: boolean;
    memoryWriteback?: boolean;
  },
  handlers: {
    onToken?: (text: string) => void;
    onSegmentBreak?: () => void;
    onTrace?: (trace: unknown) => void;
    onReady?: (data: { conversation_id?: string }) => void;
  }
): Promise<unknown> {
  const response = await fetchImpl("/api/chat/stream", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });

  if (!response.ok) {
    const text = await response.text();
    const body = text ? JSON.parse(text) as { message?: string } : {};
    throw new Error(body.message || `Request failed with ${response.status}`);
  }

  if (!response.body) {
    const body = await response.json() as unknown;
    return body;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalBody: unknown;

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const frames = buffer.split(/\n\n/u);
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      const parsed = parseSseFrame(frame);

      if (!parsed) {
        continue;
      }

      if (parsed.event === "token" && typeof parsed.data?.text === "string") {
        handlers.onToken?.(parsed.data.text);
      } else if (parsed.event === "segment_break") {
        handlers.onSegmentBreak?.();
      } else if (parsed.event === "trace") {
        handlers.onTrace?.(parsed.data);
      } else if (parsed.event === "ready") {
        handlers.onReady?.(parsed.data as { conversation_id?: string });
      } else if (parsed.event === "final") {
        finalBody = parsed.data;
      } else if (parsed.event === "error") {
        throw new Error(typeof parsed.data?.message === "string" ? parsed.data.message : "Streaming chat failed");
      }
    }

    if (done) {
      break;
    }
  }

  return finalBody ?? {};
}

function parseSseFrame(frame: string): { event: string; data?: Record<string, unknown> } | undefined {
  const lines = frame.split(/\n/u);
  const event = lines.find((line) => line.startsWith("event: "))?.slice(7).trim() ?? "message";
  const dataLines = lines.filter((line) => line.startsWith("data: "));

  if (dataLines.length === 0) {
    return { event };
  }

  return {
    event,
    data: JSON.parse(dataLines.map((line) => line.slice(6)).join("\n")) as Record<string, unknown>
  };
}
